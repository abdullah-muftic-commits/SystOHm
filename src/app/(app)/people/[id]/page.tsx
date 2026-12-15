import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Building2, MapPin, Globe, Clock, Pencil, MessagesSquare, Award, FileText, Lock, Languages, GraduationCap } from 'lucide-react';
import { requireUser } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { listActivity } from '@/lib/queries';
import { GROUP_ROLE_LABEL, CREDIT_ROLES } from '@/lib/labels';
import { resourceHref } from '@/lib/utils';
import { Card, CardHeader, Avatar, GroupTag, Badge, LinkButton } from '@/components/ui';
import { ActionForm, SubmitButton } from '@/components/ui-client';
import { ActivityFeed, KindIcon } from '@/components/items';
import { openDirect } from '@/app/(app)/messages/actions';
import { fmtDateTime } from '@/lib/time';

export default async function PersonPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const u = await requireUser();
  const d = await asUser(u.id, async (tx) => {
    const [p] = await tx<{ id: string; fullName: string; academicTitle: string | null; email: string | null; institution: string | null; country: string | null; discipline: string | null;
      researchInterests: string[]; expertise: string[]; skills: string[]; languages: string[]; responsibilities: string | null; orcid: string | null; website: string | null;
      links: { label?: string; url: string }[]; bio: string | null; timezone: string; availableForCollab: boolean; isGuest: boolean; status: string }[]>`
      select id, full_name, academic_title, email, institution, country, discipline, research_interests, expertise, skills, languages, responsibilities, orcid, website, links, bio, timezone, available_for_collab, is_guest, status
        from member_directory where id = ${id}`;
    if (!p) return null;
    const groups = await tx<{ slug: string; code: string; name: string; color: string; role: string; responsibilities: string | null }[]>`
      select g.slug, g.code, g.name, g.color, m.role::text, m.responsibilities from group_memberships m join groups g on g.id = m.group_id where m.user_id = ${id} and g.archived_at is null order by g.sort_order`;
    const roles = await tx<{ name: string }[]>`select distinct r.name from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = ${id} and ur.group_id is null and (ur.expires_at is null or ur.expires_at > now()) and r.key not in ('member')`.catch(() => []);
    // Contributions on items the viewer can see (RLS filters both tables).
    const credits = await tx<{ resourceId: string; kind: string; title: string; roles: string[] }[]>`
      select r.id as resource_id, r.kind::text, r.title, array_agg(distinct c.credit_role) as roles
        from contribution_credits c join resources r on r.id = c.resource_id where c.user_id = ${id} and r.deleted_at is null group by r.id, r.kind, r.title order by max(c.recorded_at) desc limit 12`;
    const docs = await tx<{ id: string; kind: string; title: string; last: Date }[]>`
      select r.id, r.kind::text, r.title, dc.last_contributed as last from document_contributors dc join resources r on r.id = dc.resource_id
       where dc.user_id = ${id} and r.deleted_at is null order by dc.last_contributed desc limit 8`;
    const activity = await listActivity(tx, { actorId: id, limit: 10 });
    return { p, groups, roles, credits, docs, activity };
  });
  if (!d) notFound();
  const { p } = d;
  const me = p.id === u.id;
  const name = [p.academicTitle, p.fullName].filter(Boolean).join(' ');
  const localTime = fmtDateTime(new Date(), p.timezone, 'HH:mm');
  const creditLabel = (k: string) => (CREDIT_ROLES.includes(k) ? k : k.replace(/_/g, ' '));

  return (
    <div className="mx-auto max-w-5xl">
      <nav className="mb-3 text-xs text-muted"><Link href="/people" className="hover:text-ink">People</Link></nav>
      <Card className="relative mb-6 overflow-hidden animate-rise">
        <div className="h-24 border-b border-line" style={{ background: `color-mix(in oklab, ${d.groups[0]?.color ?? 'var(--primary)'} 10%, var(--surface-2))` }} />
        <div className="px-6 pb-6">
          <div className="-mt-12 flex flex-wrap items-end gap-4">
            <Avatar id={p.id} name={name} size={96} ring className="animate-pop" />
            <div className="min-w-0 flex-1 basis-full pt-1 sm:basis-auto sm:pt-14">
              <h1 className="font-display text-2xl font-semibold text-ink sm:text-3xl">{name}</h1>
              <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
                {p.institution && <span className="flex items-center gap-1"><Building2 className="h-4 w-4" />{p.institution}</span>}
                {p.country && <span className="flex items-center gap-1"><MapPin className="h-4 w-4" />{p.country}</span>}
                {p.discipline && <span className="flex items-center gap-1"><GraduationCap className="h-4 w-4" />{p.discipline}</span>}
                <span className="flex items-center gap-1" title={p.timezone}><Clock className="h-4 w-4" />{localTime} local time</span>
              </div>
            </div>
            <div className="flex gap-2 pb-1 sm:pt-14">
              {me ? <LinkButton href="/settings" size="sm"><Pencil className="h-4 w-4" />Edit profile</LinkButton>
                : !u.isGuest && p.status === 'active' && (
                  <ActionForm action={openDirect}><input type="hidden" name="people" value={p.id} /><SubmitButton size="sm"><MessagesSquare className="h-4 w-4" />Message</SubmitButton></ActionForm>
                )}
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-1.5">
            {p.availableForCollab && <Badge tone="success">Open to collaboration</Badge>}
            {p.isGuest && <Badge tone="ochre">External guest</Badge>}
            {p.status !== 'active' && <Badge tone="neutral">{p.status === 'suspended' ? 'Suspended' : 'No longer active'}</Badge>}
            {d.roles.map((r) => <Badge key={r.name} tone="primary">{r.name}</Badge>)}
          </div>
        </div>
      </Card>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="min-w-0 space-y-5">
          {(p.bio || p.researchInterests.length > 0 || p.expertise.length > 0) && (
            <Card className="space-y-5 p-6">
              {p.bio && <div><h2 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted">About</h2><p className="whitespace-pre-wrap text-[15px] leading-relaxed text-ink">{p.bio}</p></div>}
              {p.expertise.length > 0 && <div><h2 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted">Expertise</h2><div className="flex flex-wrap gap-1.5">{p.expertise.map((e) => <Link key={e} href={`/people?q=${encodeURIComponent(e)}`}><Badge tone="accent">{e}</Badge></Link>)}</div></div>}
              {p.researchInterests.length > 0 && <div><h2 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted">Research interests</h2><div className="flex flex-wrap gap-1.5">{p.researchInterests.map((e) => <Badge key={e}>{e}</Badge>)}</div></div>}
              {p.skills.length > 0 && <div><h2 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted">Methods & skills</h2><div className="flex flex-wrap gap-1.5">{p.skills.map((e) => <Badge key={e}>{e}</Badge>)}</div></div>}
            </Card>
          )}
          <Card>
            <CardHeader title="Contributions" icon={<Award />} subtitle="CRediT roles recorded on items you can see. Not a ranking." action={<Link href={me ? '/contributions' : `/contributions?person=${p.id}`} className="text-xs text-primary hover:underline">All contributions</Link>} />
            <ul className="px-3 pb-3">
              {d.credits.length === 0 && d.docs.length === 0 && <li className="px-2 pb-2 text-sm text-muted">No visible contributions recorded yet.</li>}
              {d.credits.map((c) => (
                <li key={c.resourceId}><Link href={resourceHref(c.kind, c.resourceId)} className="flex items-start gap-2 rounded-lg px-2 py-1.5 hover:bg-surface-2">
                  <KindIcon kind={c.kind} className="mt-0.5 h-4 w-4 text-muted" />
                  <span className="min-w-0 flex-1"><span className="block truncate text-sm text-ink">{c.title}</span><span className="text-xs text-muted">{c.roles.map(creditLabel).join(' · ')}</span></span>
                </Link></li>
              ))}
              {d.docs.filter((x) => !d.credits.some((c) => c.resourceId === x.id)).map((x) => (
                <li key={x.id}><Link href={resourceHref(x.kind, x.id)} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-surface-2">
                  <FileText className="h-4 w-4 text-muted" /><span className="flex-1 truncate text-sm text-ink">{x.title}</span><span className="text-xs text-muted">edited</span>
                </Link></li>
              ))}
            </ul>
          </Card>
          <Card><CardHeader title="Recent activity" /><div className="px-2 pb-3"><ActivityFeed items={d.activity} tz={u.timezone} empty="No recent activity you can see." /></div></Card>
        </div>
        <aside className="space-y-5">
          <Card>
            <CardHeader title="Groups" />
            <ul className="space-y-2 px-4 pb-4">
              {d.groups.length === 0 && <li className="text-sm text-muted">Not in any group yet.</li>}
              {d.groups.map((g) => (
                <li key={g.slug}><Link href={`/wg/${g.slug}`} className="block rounded-xl border border-line p-2.5 transition hover:border-line-strong">
                  <div className="flex items-center gap-2"><GroupTag code={g.code} color={g.color} /><span className="text-xs font-medium text-ink-2">{GROUP_ROLE_LABEL[g.role]}</span></div>
                  <div className="mt-1 line-clamp-2 text-xs text-muted">{g.name}</div>
                  {g.responsibilities && <div className="mt-1 text-xs text-ink-2">{g.responsibilities}</div>}
                </Link></li>
              ))}
            </ul>
          </Card>
          <Card className="space-y-2.5 p-4 text-sm">
            {p.email && <div className="truncate"><span className="block text-[11px] text-muted">Email</span><a href={`mailto:${p.email}`} className="text-primary hover:underline">{p.email}</a></div>}
            {p.orcid && <div><span className="block text-[11px] text-muted">ORCID</span><a href={`https://orcid.org/${p.orcid}`} target="_blank" rel="noopener noreferrer" className="font-mono text-xs text-primary hover:underline">{p.orcid}</a></div>}
            {p.website && /^https?:\/\//.test(p.website) && <div className="truncate"><span className="block text-[11px] text-muted">Website</span><a href={p.website} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 text-primary hover:underline"><Globe className="h-3.5 w-3.5" />{p.website.replace(/^https?:\/\//, '')}</a></div>}
            {Array.isArray(p.links) && p.links.filter((l) => /^https?:\/\//.test(l.url)).map((l) => <div key={l.url} className="truncate"><a href={l.url} target="_blank" rel="noopener noreferrer nofollow" className="text-primary hover:underline">{l.label || l.url}</a></div>)}
            {p.languages.length > 0 && <div><span className="block text-[11px] text-muted">Languages</span><span className="inline-flex items-center gap-1 text-ink-2"><Languages className="h-3.5 w-3.5" />{p.languages.join(', ')}</span></div>}
            {p.responsibilities && <div><span className="block text-[11px] text-muted">Responsibilities in the Action</span><span className="text-ink-2">{p.responsibilities}</span></div>}
            {!p.email && !p.orcid && !p.website && <p className="flex items-center gap-1.5 text-xs text-muted"><Lock className="h-3.5 w-3.5" />Contact details are not shared with you.</p>}
          </Card>
        </aside>
      </div>
    </div>
  );
}
