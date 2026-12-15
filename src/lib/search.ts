import 'server-only';
import { asUser } from './db';
import type { CurrentUser } from './auth';
import { resourceHref } from './utils';

export type SearchResult = { id: string; kind: string; title: string; href: string; snippet: string | null; group: string | null; color: string | null; updatedAt: Date | null; rank: number };

/**
 * Universal search. Every query runs as the requesting user under row-level security, so restricted
 * content never appears in titles, snippets, counts or suggestions for people who cannot see it.
 */
export async function search(u: CurrentUser, raw: string, o: { limit?: number; kind?: string; groupId?: string; from?: string; to?: string } = {}): Promise<SearchResult[]> {
  const q = raw.trim().slice(0, 200);
  if (!q) return [];
  const limit = o.limit ?? 20;
  const like = `%${q.replace(/[%_\\]/g, (m) => '\\' + m)}%`;
  const kind = o.kind && o.kind !== 'all' ? o.kind : null;
  return asUser(u.id, async (tx) => {
    const out: SearchResult[] = [];
    if (!kind || !['person', 'message'].includes(kind)) {
      const rows = await tx<{ id: string; kind: string; title: string; snippet: string | null; groupCode: string | null; color: string | null; updatedAt: Date; rank: number }[]>`
        with q as (select websearch_to_tsquery('english', ${q}) as tsq)
        select r.id, r.kind::text, r.title, g.code as group_code, g.color, r.updated_at,
               ts_headline('english', coalesce(r.description, '') || ' ' || left(coalesce(r.search_text, ''), 20000), q.tsq,
                           'StartSel=<mark>,StopSel=</mark>,MaxWords=18,MinWords=6,MaxFragments=1') as snippet,
               ts_rank(r.search_vector, q.tsq) + case when r.title ilike ${like} then 0.5 else 0 end as rank
          from resources r cross join q left join groups g on g.id = r.owner_group_id
         where r.deleted_at is null and (r.search_vector @@ q.tsq or r.title ilike ${like})
           and (${kind}::text is null or r.kind::text = ${kind})
           and (${o.groupId ?? null}::uuid is null or r.owner_group_id = ${o.groupId ?? null}::uuid)
           and (${o.from ?? null}::date is null or r.updated_at >= ${o.from ?? null}::date)
           and (${o.to ?? null}::date is null or r.updated_at < ${o.to ?? null}::date + 1)
           and (r.kind <> 'channel' or r.title ilike ${like})
         order by rank desc, r.updated_at desc limit ${limit}`;
      for (const r of rows) out.push({ id: r.id, kind: r.kind, title: r.title, href: resourceHref(r.kind, r.id), snippet: r.snippet?.includes('<mark>') ? sanitize(r.snippet) : null, group: r.groupCode, color: r.color, updatedAt: r.updatedAt, rank: Number(r.rank) });
    }
    if ((!kind || kind === 'message') && !u.isGuest) {
      const msgs = await tx<{ id: string; channelId: string; channel: string; snippet: string; createdAt: Date; rank: number; threadRootId: string | null }[]>`
        select m.id, m.channel_id, r.title as channel, m.created_at, m.thread_root_id,
               ts_headline('english', m.body, websearch_to_tsquery('english', ${q}), 'StartSel=<mark>,StopSel=</mark>,MaxWords=20,MinWords=6') as snippet,
               ts_rank(m.search_vector, websearch_to_tsquery('english', ${q})) as rank
          from messages m join resources r on r.id = m.channel_id
         where m.deleted_at is null and m.search_vector @@ websearch_to_tsquery('english', ${q})
         order by rank desc, m.created_at desc limit ${Math.ceil(limit / 2)}`;
      for (const m of msgs) out.push({ id: m.id, kind: 'message', title: `Message in #${m.channel}`, href: `/messages/${m.channelId}?m=${m.threadRootId ?? m.id}`, snippet: sanitize(m.snippet), group: null, color: null, updatedAt: m.createdAt, rank: Number(m.rank) * 0.9 });
    }
    if ((!kind || kind === 'person') && !u.isGuest) {
      const people = await tx<{ id: string; fullName: string; institution: string | null; country: string | null; rank: number }[]>`
        select id, full_name, institution, country,
               ts_rank(search_vector, websearch_to_tsquery('english', ${q})) + similarity(full_name, ${q}) as rank
          from member_directory
         where status = 'active' and (search_vector @@ websearch_to_tsquery('english', ${q}) or full_name ilike ${like} or similarity(full_name, ${q}) > 0.3)
         order by rank desc limit ${Math.ceil(limit / 3)}`;
      for (const p of people) out.push({ id: p.id, kind: 'person', title: p.fullName, href: `/people/${p.id}`, snippet: sanitize([p.institution, p.country].filter(Boolean).join(', ')), group: null, color: null, updatedAt: null, rank: Number(p.rank) + 0.2 });
    }
    return out.sort((a, b) => b.rank - a.rank).slice(0, limit);
  });
}

/** ts_headline output contains user text; escape everything except the <mark> tags we asked for. */
function sanitize(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/&lt;mark&gt;/g, '<mark>').replace(/&lt;\/mark&gt;/g, '</mark>');
}
