/**
 * SystOHm Connect — background worker.  Run with `npm run worker` (one or more instances).
 *
 *  - Claims queued jobs with FOR UPDATE SKIP LOCKED, so several workers can run safely side by side.
 *    Failed jobs are retried with exponential back-off and marked failed after `max_attempts`
 *    (visible on the Admin overview).
 *  - Once a minute, one worker (holding a PostgreSQL advisory lock) runs the periodic tasks:
 *    notification emails, summaries, reminders, and — hourly — trash purge, retention and housekeeping.
 */
import { hostname } from 'node:os';
import { sys } from '../src/lib/db';
import {
  runJob, emailNotifications, sendDigests, taskReminders, meetingReminders, purgeTrash, applyRetention, housekeeping, type Job,
} from '../src/lib/worker-tasks';

const ID = `${hostname()}:${process.pid}`;
const POLL_MS = Number(process.env.WORKER_POLL_MS || 3000);
const SCHEDULER_LOCK = 778_201;
let stopping = false;
let lastMinute = 0;
let lastHour = 0;
let lastSeen = 0;

const log = (...a: unknown[]) => console.log(new Date().toISOString(), '[worker]', ...a);

async function claim(): Promise<Job[]> {
  return sys<Job[]>`
    update jobs set locked_at = now(), locked_by = ${ID}, attempts = attempts + 1
     where id in (select id from jobs
                   where done_at is null and failed_at is null and run_at <= now()
                     and (locked_at is null or locked_at < now() - interval '10 minutes')
                   order by run_at, id limit 10 for update skip locked)
    returning id, kind, payload, attempts, max_attempts`;
}

async function processJobs() {
  const jobs = await claim();
  for (const j of jobs) {
    try {
      await runJob(j);
      await sys`update jobs set done_at = now(), locked_at = null, last_error = null where id = ${j.id}`;
    } catch (e) {
      const msg = String((e as Error).message ?? e).slice(0, 1000);
      const final = j.attempts >= j.maxAttempts;
      await sys`update jobs set locked_at = null, last_error = ${msg},
                  failed_at = ${final ? sys`now()` : null},
                  run_at = now() + make_interval(secs => ${Math.min(3600, 30 * 2 ** j.attempts)}) where id = ${j.id}`;
      log(`job ${j.id} (${j.kind}) ${final ? 'failed permanently' : 'will retry'}:`, msg);
    }
  }
  return jobs.length;
}

async function step(name: string, fn: () => Promise<unknown>) {
  try { const r = await fn(); if (r && (typeof r !== 'object' || Object.values(r).some(Boolean))) log(name, r); }
  catch (e) { log(`${name} failed:`, (e as Error).message); }
}

/** Tells Administration → Overview that a worker is running, also when there is nothing to do. */
async function reportAlive() {
  if (Date.now() - lastSeen < 30_000) return;
  await sys`insert into worker_status (seen_at) values (now()) on conflict (only_row) do update set seen_at = excluded.seen_at`;
  lastSeen = Date.now();
}

async function periodic() {
  const now = Date.now();
  if (now - lastMinute < 60_000) return;
  lastMinute = now;
  // Only one worker runs the schedule at a time. Session-level lock on a reserved connection.
  const conn = await sys.reserve();
  try {
    const [{ ok }] = await conn<{ ok: boolean }[]>`select pg_try_advisory_lock(${SCHEDULER_LOCK}) as ok`;
    if (!ok) return;
    try {
      await step('notification emails', emailNotifications);
      await step('digests', sendDigests);
      await step('task reminders', taskReminders);
      await step('meeting reminders', meetingReminders);
      if (now - lastHour >= 3_600_000) {
        lastHour = now;
        await step('trash purge', purgeTrash);
        await step('retention', applyRetention);
        await step('housekeeping', housekeeping);
      }
    } finally {
      await conn`select pg_advisory_unlock(${SCHEDULER_LOCK})`;
    }
  } finally {
    conn.release();
  }
}

async function main() {
  log(`started (${ID})`);
  while (!stopping) {
    let n = 0;
    try {
      await reportAlive();
      n = await processJobs();
      await periodic();
    } catch (e) {
      log('loop error:', (e as Error).message);
    }
    if (!n) await new Promise((r) => setTimeout(r, POLL_MS));
  }
  await sys.end({ timeout: 5 });
  log('stopped');
}

for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => { stopping = true; });
if (process.argv.includes('--once')) {
  // Single pass (used by tests and cron-style deployments): drain the queue and run every periodic task once.
  (async () => {
    while (await processJobs()) { /* drain */ }
    lastHour = 0; await periodic();
    while (await processJobs()) { /* deliver what the periodic tasks queued */ }
    await sys.end({ timeout: 5 });
  })();
} else {
  main();
}
