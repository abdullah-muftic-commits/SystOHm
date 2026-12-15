import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Settings2, Users, LayoutTemplate, Info, PanelTop, Plus } from 'lucide-react';
import { requireMember, can, canGroup, isLeader } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { groupBySlug, groupMembers } from '@/lib/queries';
import { Card, CardHeader, Notice, btn } from '@/components/ui';
import { NavPagesEditor, NewPageDialog } from '@/components/pages/page-client';
import { PAGE_TEMPLATES } from '@/lib/page-model';
import { WorkspaceForm, AddMembers, MemberRow } from './client';

export const metadata = { title: 'Customise workspace' };

export default async function CustomisePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const u = await requireMember();
  const d = await asUser(u.id, async (tx) => {
    const g = await groupBySlug(tx, slug);
    if (!g) return null;
    const pages = await tx<{ id: string; title: string; icon: string | null; showInNav: boolean }[]>`
      select r.id, r.title, pg.icon, pg.show_in_nav from pages pg join resources r on r.id = pg.resource_id
       where r.owner_group_id = ${g.id} and r.parent_id is null and r.deleted_at is null and r.archived_at is null order by pg.nav_position, r.created_at`;
    return { g, members: await groupMembers(tx, g.id), pages };
  });
  if (!d) notFound();
  const { g } = d;
  const workspace = canGroup(u, g.id, 'group.manage_workspace') || u.coordinatorAccess.some((c) => c.groupId === g.id && c.level === 'full') || can(u, 'groups.manage');
  const members = isLeader(u, g.id) || can(u, 'groups.manage') || can(u, 'users.manage');
  const canLead = can(u, 'groups.manage') || can(u, 'roles.manage');
  if (!workspace && !members) {
    return <Notice tone="warning" title="Not available">Only the group&apos;s leaders, authorised coordinators and administrators can customise this workspace. <Link href={`/wg/${g.slug}`} className="underline">Back to the group</Link></Notice>;
  }
  const s = g.settings as { hiddenSections?: string[]; welcome?: string | null; defaultVisibility?: string };
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex items-center gap-2 text-sm text-muted"><Settings2 className="h-4 w-4" />Workspace settings for <b className="text-ink">{g.code}</b>. Every change is recorded in the audit trail.</div>
      {workspace && (
        <Card><CardHeader title="Workspace" icon={<LayoutTemplate />} subtitle="How the group presents itself and which sections it uses." />
          <div className="px-5 pb-5"><WorkspaceForm groupId={g.id} admin={can(u, 'groups.manage')} v={{ name: g.name, code: g.code, description: g.description, objectives: g.objectives, color: g.color, hidden: s.hiddenSections ?? [], welcome: s.welcome ?? null, defaultVisibility: s.defaultVisibility ?? 'group' }} /></div>
        </Card>
      )}
      {workspace && (
        <Card>
          <CardHeader title="Pages & tabs" icon={<PanelTop />} subtitle="Pages shown as tabs of this workspace, in order. Drag to reorder; hide a page to keep it without a tab."
            action={<NewPageDialog groups={[{ id: g.id, code: g.code, name: g.name }]} defaultGroup={g.id} canAction={false} customiseGroups={[g.id]}
              templates={Object.entries(PAGE_TEMPLATES).map(([key, t]) => ({ key, label: t.label, description: t.description, icon: t.icon }))}
              trigger={<button type="button" className={btn('secondary', 'sm')}><Plus className="h-3.5 w-3.5" />New page</button>} />} />
          <div className="px-5 pb-5"><NavPagesEditor key={d.pages.map((p) => `${p.id}${p.showInNav}`).join()} groupId={g.id} pages={d.pages} /></div>
        </Card>
      )}
      {members && (
        <Card>
          <CardHeader title={`Members (${d.members.length})`} icon={<Users />} action={<AddMembers groupId={g.id} canLead={canLead} />} />
          {!canLead && <p className="mx-5 mb-3 flex gap-1.5 text-xs text-muted"><Info className="h-3.5 w-3.5 shrink-0" />Leaders and co-leaders are appointed by the Chair or platform administrators, so their roles are locked here.</p>}
          <ul className="divide-y divide-line border-t border-line">
            {d.members.map((m) => <MemberRow key={m.userId} groupId={g.id} m={m} canLead={canLead} self={m.userId === u.id} />)}
          </ul>
        </Card>
      )}
    </div>
  );
}
