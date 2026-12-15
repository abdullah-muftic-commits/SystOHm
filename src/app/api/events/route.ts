import { getCurrentUser } from '@/lib/auth';
import { sys, asUser } from '@/lib/db';

export const dynamic = 'force-dynamic';

type Ev = { t: string; u?: string; c?: string; r?: string; [k: string]: unknown };
type Client = { userId: string; send: (e: Ev) => void };
const g = globalThis as unknown as { __scClients?: Set<Client>; __scListening?: Promise<unknown> };
const clients = (g.__scClients ??= new Set());

/** Permission cache: (user, resource) → visible, kept briefly so revocation takes effect within seconds. */
const permCache = new Map<string, { v: boolean; at: number }>();
async function canSee(userId: string, rid: string) {
  const k = `${userId}:${rid}`;
  const hit = permCache.get(k);
  if (hit && Date.now() - hit.at < 10_000) return hit.v;
  const v = await asUser(userId, async (tx) => (await tx<{ v: boolean }[]>`select app.can_view(${rid}) as v`)[0]?.v ?? false).catch(() => false);
  permCache.set(k, { v, at: Date.now() });
  if (permCache.size > 20000) permCache.clear();
  return v;
}

function ensureListener() {
  g.__scListening ??= sys.listen('sc_events', async (payload) => {
    let e: Ev;
    try { e = JSON.parse(payload); } catch { return; }
    if (e.t === 'perm') { permCache.clear(); }
    for (const c of clients) {
      if (e.u) { if (e.u === c.userId) c.send(e); continue; }
      const rid = (e.c ?? e.r) as string | undefined;
      if (!rid) continue;
      if (await canSee(c.userId, rid)) c.send(e);
    }
  });
}

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response('Unauthorized', { status: 401 });
  ensureListener();
  const enc = new TextEncoder();
  let client: Client;
  let ping: ReturnType<typeof setInterval>;
  let check: ReturnType<typeof setInterval>;
  const stream = new ReadableStream({
    start(controller) {
      const write = (s: string) => { try { controller.enqueue(enc.encode(s)); } catch { /* closed */ } };
      client = { userId: user.id, send: (e) => write(`data: ${JSON.stringify(e)}\n\n`) };
      clients.add(client);
      write(`retry: 3000\ndata: {"t":"hello"}\n\n`);
      ping = setInterval(() => write(`: ping\n\n`), 25_000);
      // Close the stream promptly if the account is suspended/deactivated or the session revoked.
      check = setInterval(async () => {
        const [s] = await sys<{ ok: boolean }[]>`select exists(select 1 from sessions s join users u on u.id = s.user_id where s.id = ${user.sessionId} and s.revoked_at is null and u.status = 'active') as ok`;
        if (!s?.ok) { clients.delete(client); clearInterval(ping); clearInterval(check); try { controller.close(); } catch {} }
      }, 15_000);
      req.signal.addEventListener('abort', () => { clients.delete(client); clearInterval(ping); clearInterval(check); try { controller.close(); } catch {} });
    },
    cancel() { clients.delete(client); clearInterval(ping); clearInterval(check); },
  });
  return new Response(stream, { headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' } });
}
