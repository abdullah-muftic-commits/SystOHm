import Link from 'next/link';
import { FolderKanban, Lock, Users } from 'lucide-react';
import type { CurrentUser } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { Card, EmptyState, GroupTag, AvatarStack, Badge, Progress } from '@/components/ui';
import { NewProjectButton } from './projects-client';
import { fmtDay } from '@/lib/time';

export async function ProjectsView({ u, groupId, sp }: { u: CurrentUser; groupId?: string; sp: Record<string, string | undefined> }) {
  const rows = await asUser(u.id, (tx) => tx<{ id: string; title: string; description: string | null; visibility: string; groupCode: string | null; groupColor: string | null; startsOn: string | null; endsOn: string | null;
    isCrossGroup: boolean; leadName: string | null; members: { id: string; name: string }[]; total: number; done: number; shared: string[]; archived: boolean }[]>`
    select r.id, r.title, r.description, r.visibility::text, g.code as group_code, g.color as group_color, p.starts_on::text, p.ends_on::text, p.is_cross_group,
           app.display_name(p.lead_id) as lead_name, r.archived_at is not null as archived,
           coalesce((select json_agg(json_build_object('id', m.user_id, 'name', app.display_name(m.user_id))) from project_members m where m.project_id = r.id), '[]') as members,
           (select count(*)::int from tasks t join resources tr on tr.id = t.resource_id where tr.project_id = r.id and tr.deleted_at is null) as total,
           (select count(*)::int from tasks t join resources tr on tr.id = t.resource_id where tr.project_id = r.id and tr.deleted_at is null and t.task_status = 'completed') as done,
           coalesce((select array_agg(g2.code) from resource_groups rg join groups g2 on g2.id = rg.group_id where rg.resource_id = r.id), '{}') as shared
      from projects p join resources r on r.id = p.resource_id left join groups g on g.id = r.owner_group_id
     where r.deleted_at is null and (${groupId ?? null}::uuid is null or r.owner_group_id = ${groupId ?? null}::uuid or exists (select 1 from resource_groups rg where rg.resource_id = r.id and rg.group_id = ${groupId ?? null}::uuid))
     order by r.archived_at nulls first, p.ends_on nulls last, r.title`);
  const groups = u.groups.filter((g) => g.role !== 'observer').map((g) => ({ id: g.groupId, code: g.code, name: g.name }));
  return (
    <div className="space-y-4">
      {groups.length > 0 && <div className="flex justify-end"><NewProjectButton groups={groups} allGroups={u.groups.map((g) => ({ id: g.groupId, code: g.code, name: g.name }))} defaultGroup={groupId ?? null} openInitially={sp.new === '1'} /></div>}
      {rows.length === 0 ? <EmptyState icon={<FolderKanban />} title="No projects yet">Projects bring together a small team, its tasks and its documents — including temporary teams across Working Groups.</EmptyState> : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((p, i) => (
            <Link key={p.id} href={`/projects/${p.id}`} className="animate-rise" style={{ animationDelay: `${i * 35}ms` }}>
              <Card hover className="flex h-full flex-col p-5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <GroupTag code={p.groupCode} color={p.groupColor} />{p.shared.map((c) => <Badge key={c}>{c}</Badge>)}
                  {p.isCrossGroup && <Badge tone="accent">Cross-WG</Badge>}{p.visibility === 'project' && <Badge><Lock className="h-3 w-3" />Team only</Badge>}{p.archived && <Badge>Archived</Badge>}
                </div>
                <h3 className="mt-2 font-display text-lg font-semibold leading-snug text-ink">{p.title}</h3>
                {p.description && <p className="mt-1 line-clamp-2 text-sm text-muted">{p.description}</p>}
                <div className="mt-auto pt-4">
                  <div className="mb-1 flex justify-between text-xs text-muted"><span>{p.done}/{p.total} tasks done</span><span>{p.endsOn ? `ends ${fmtDay(p.endsOn)}` : ''}</span></div>
                  <Progress value={p.total ? (p.done / p.total) * 100 : 0} tone="accent" />
                  <div className="mt-3 flex items-center gap-2 text-xs text-muted"><AvatarStack people={p.members} size={22} /><span className="truncate"><Users className="mr-1 inline h-3 w-3" />Lead: {p.leadName ?? '—'}</span></div>
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
