'use server';
import { requireMember, can, rateLimit } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { run, UserError } from '@/lib/action';
import { audit } from '@/lib/events';
import { getSettings } from '@/lib/settings';
import { AssistantError, aiStatus, askPrompt, channelSources, classificationCeiling, gatherSources, generate, summaryPrompt, type AiSettings, type Source } from '@/lib/assistant';

export type AssistantReply = {
  answer: string | null; notice: string | null; withheld: number;
  sources: Pick<Source, 'n' | 'title' | 'href' | 'kind' | 'group'>[];
};
const pub = (s: Source[]) => s.map(({ n, title, href, kind, group }) => ({ n, title, href, kind, group }));

async function context() {
  const u = await requireMember();
  const ai = (await getSettings()).ai as AiSettings;
  return { u, ai, status: aiStatus(ai, can(u, 'ai.use')), ceiling: classificationCeiling(ai) };
}

async function callModel(u: { id: string }, ai: AiSettings, task: string, prompt: string, sources: Source[], extra: Record<string, unknown>) {
  if (!(await rateLimit(`ai:${u.id}`, 30, 3600))) throw new UserError('You have reached the limit of 30 assistant requests per hour.');
  // Record what was sent (identifiers only, never the content) before it leaves the platform.
  await asUser(u.id, (tx) => audit(tx, 'ai.request', { new: { task, provider: ai.provider, model: ai.model || null, sourceIds: sources.map((s) => s.id), ...extra } }));
  try { return await generate(ai, prompt); }
  catch (e) {
    if (e instanceof AssistantError) throw new UserError(e.message);
    console.error('[assistant]', (e as Error).message);
    throw new UserError('The assistant could not be reached. The sources below are still available.');
  }
}

export async function askAssistant(question: string) {
  return run(async (): Promise<AssistantReply> => {
    const q = question.trim().slice(0, 1000);
    if (q.length < 3) throw new UserError('Ask a question of at least a few words.');
    const { u, ai, status, ceiling } = await context();
    const { sources, withheld } = await gatherSources(u, q, status.ok ? ceiling : 3);
    if (!status.ok) return { answer: null, notice: status.reason, sources: pub(sources), withheld: 0 };
    if (!sources.length) return { answer: null, notice: withheld ? 'Matching items exist, but their classification does not allow sending them to the configured model.' : 'Nothing you can open matches this question. Try other words.', sources: [], withheld };
    try {
      const answer = await callModel(u, ai, 'ask', askPrompt(q, sources), sources, { withheld });
      return { answer, notice: null, sources: pub(sources), withheld };
    } catch (e) {
      if (e instanceof UserError) return { answer: null, notice: e.message, sources: pub(sources), withheld };
      throw e;
    }
  });
}

export async function summariseChannel(channelId: string, days: number) {
  return run(async (): Promise<AssistantReply> => {
    if (!/^[0-9a-f-]{36}$/.test(channelId)) throw new UserError('Choose a channel.');
    const d = [1, 7, 14, 30].includes(days) ? days : 7;
    const { u, ai, status, ceiling } = await context();
    if (!status.ok) throw new UserError(status.reason);
    const c = await channelSources(u, channelId, d, ceiling);
    if (!c) throw new UserError('This channel is not available to you.');
    if (c.blocked) throw new UserError(c.blocked);
    if (!c.sources.length) return { answer: null, notice: `No messages in #${c.title} in the last ${d} days.`, sources: [], withheld: 0 };
    const answer = await callModel(u, ai, 'summarise_channel', summaryPrompt(c.title, c.sources, d), c.sources, { channelId, days: d });
    return { answer, notice: null, sources: pub(c.sources), withheld: 0 };
  });
}
