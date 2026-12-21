import Link from 'next/link';
import { Download, ExternalLink, Pencil, Upload } from 'lucide-react';
import { requireMember, can } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { PageHeader, EmptyState, Badge, GroupTag, btn } from '@/components/ui';
import { ActionButton } from '@/components/ui-client';
import { resourceHref } from '@/lib/utils';
import { LICENCES, UPLOAD_TYPES, zenodoBase, zenodoConfigured, type DepositMetadata } from '@/lib/zenodo';
import { DepositForm, DoiForm, SendButton, ZenodoNotice } from './client';
import { withdrawDeposit } from './actions';
import { IconOutputs } from '@/components/icons/nav-icons';

export const metadata = { title: 'Public outputs' };

const COST_ACK = 'This publication is based upon work from COST Action CA25122 – Systems Thinking for One Health implementation (SystOHm), supported by COST (European Cooperation in Science and Technology).';
const STATUS: Record<string, { label: string; tone: 'neutral' | 'ochre' | 'success' | 'primary' }> = {
  prepared: { label: 'Prepared', tone: 'ochre' }, draft_created: { label: 'Draft on Zenodo', tone: 'primary' }, published: { label: 'Published', tone: 'success' }, withdrawn: { label: 'Withdrawn', tone: 'neutral' },
};

export default async function OutputsPage() {
  const u = await requireMember();
  if (!can(u, 'outputs.deposit')) {
    return <div className="mx-auto max-w-3xl"><EmptyState title="Not available">Depositing outputs in public repositories needs the “Deposit approved outputs” permission, usually held by the Chair and Vice-Chair.</EmptyState></div>;
  }
  const data = await asUser(u.id, async (tx) => {
    const outputs = await tx<{ id: string; kind: string; title: string; description: string | null; status: string | null; tags: string[]; licence: string | null; doi: string | null;
                              groupCode: string | null; groupColor: string | null; deliverable: string | null; updatedAt: Date }[]>`
      select r.id, r.kind::text, r.title, r.description, r.status, r.tags, r.licence, r.doi, g.code as group_code, g.color as group_color, r.updated_at,
             (select string_agg(d.code, ', ') from deliverables d join resources dr on dr.id = d.resource_id where d.final_output_id = r.id and dr.deleted_at is null) as deliverable
        from resources r left join groups g on g.id = r.owner_group_id
       where r.deleted_at is null and r.kind in ('document','file')
         and (r.status = 'approved' or exists (select 1 from deliverables d where d.final_output_id = r.id))
       order by r.updated_at desc limit 200`;
    const credits = await tx<{ resourceId: string; name: string; affiliation: string | null; orcid: string | null; role: string }[]>`
      select c.resource_id, p.full_name as name, i.name as affiliation, p.orcid, string_agg(c.credit_role, ', ') as role
        from contribution_credits c join profiles p on p.user_id = c.user_id left join institutions i on i.id = p.institution_id
       where c.resource_id = any(${outputs.map((o) => o.id)}) group by c.resource_id, p.full_name, i.name, p.orcid`;
    const deposits = await tx<{ id: string; resourceId: string; title: string; status: string; metadata: DepositMetadata; remoteUrl: string | null; doi: string | null; updatedAt: Date; by: string }[]>`
      select d.id, d.resource_id, r.title, r.kind::text, d.status, d.metadata, d.remote_url, d.doi, d.updated_at, app.display_name(coalesce(d.updated_by, d.created_by)) as by
        from deposits d join resources r on r.id = d.resource_id order by d.updated_at desc`;
    return { outputs, credits, deposits };
  });
  const configured = zenodoConfigured();
  const active = new Set(data.deposits.filter((d) => d.status === 'prepared' || d.status === 'draft_created').map((d) => d.resourceId));
  const published = new Map(data.deposits.filter((d) => d.status === 'published').map((d) => [d.resourceId, d.doi]));
  const today = new Date().toISOString().slice(0, 10);
  // Zenodo wants "Family, Given". Names are shown as entered in profiles, so the preparer checks the order.
  const asCitationName = (n: string) => { const p = n.replace(/^(Dr\.|Prof\.|Mr\.|Ms\.|Mrs\.)\s+/i, '').trim().split(/\s+/); return p.length > 1 ? `${p.at(-1)}, ${p.slice(0, -1).join(' ')}` : n; };

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader eyebrow="Knowledge continuity" icon={<IconOutputs />} title="Public outputs"
        subtitle="Deposit approved outputs in Zenodo so they receive a DOI and stay available after the Action ends. Every step is recorded in the audit log." />
      <div className="mb-6"><ZenodoNotice configured={configured} base={zenodoBase()} /></div>

      <section className="mb-10">
        <h2 className="eyebrow mb-3">Deposits</h2>
        {data.deposits.length === 0 ? <p className="border border-line bg-surface px-4 py-6 text-sm text-muted">No deposits yet. Prepare one from the list of approved outputs below.</p> : (
          <ul className="divide-y divide-line border border-line bg-surface">
            {data.deposits.map((d) => (
              <li key={d.id} className="grid grid-cols-1 gap-3 px-4 py-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2"><Badge tone={STATUS[d.status].tone}>{STATUS[d.status].label}</Badge>
                    <span className="truncate font-medium text-ink">{d.metadata.title}</span></div>
                  <div className="mt-1 font-mono text-[11px] text-muted">
                    {d.metadata.creators.length} author{d.metadata.creators.length === 1 ? '' : 's'} · {d.metadata.licence.toUpperCase()} · {d.updatedAt.toISOString().slice(0, 10)} · {d.by}
                    {d.doi && <> · <a className="text-cobalt underline-offset-2 hover:underline" href={`https://doi.org/${d.doi}`} target="_blank" rel="noopener noreferrer">{d.doi}</a></>}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {d.status === 'prepared' && (
                    <DepositForm resourceId={d.resourceId} depositId={d.id} initial={d.metadata} licences={LICENCES} uploadTypes={UPLOAD_TYPES}
                      trigger={<button className={btn('ghost', 'sm')}><Pencil className="h-3.5 w-3.5" />Edit</button>} />
                  )}
                  {d.status !== 'withdrawn' && <a href={`/api/deposits/${d.id}/package`} className={btn('secondary', 'sm')}><Download className="h-3.5 w-3.5" />Package</a>}
                  {d.status === 'prepared' && <SendButton id={d.id} configured={configured} />}
                  {d.remoteUrl && <a href={d.remoteUrl} target="_blank" rel="noopener noreferrer" className={btn('secondary', 'sm')}>Open on Zenodo<ExternalLink className="h-3.5 w-3.5" /></a>}
                  {(d.status === 'prepared' || d.status === 'draft_created') && <DoiForm id={d.id} />}
                  {(d.status === 'prepared' || d.status === 'draft_created') && (
                    <ActionButton action={withdrawDeposit.bind(null, d.id)} variant="danger-ghost" confirm={d.status === 'draft_created' ? 'Withdraw this deposit? Also delete the draft on Zenodo.' : 'Withdraw this prepared deposit?'}>Withdraw</ActionButton>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className="eyebrow mb-1">Approved outputs you can deposit</h2>
        <p className="mb-3 text-sm text-muted">Approved documents and the recorded final outputs of deliverables, limited to what you can open.</p>
        {data.outputs.length === 0 ? <EmptyState title="No approved outputs yet">Documents appear here once they are approved, and files once they are recorded as a deliverable’s final output.</EmptyState> : (
          <ul className="divide-y divide-line border border-line bg-surface">
            {data.outputs.map((o) => {
              const suggested = data.credits.filter((c) => c.resourceId === o.id).map((c) => ({ name: asCitationName(c.name), affiliation: c.affiliation ?? '', orcid: c.orcid ?? '', role: c.role }));
              const initial: DepositMetadata = {
                title: o.title, description: o.description ?? '', uploadType: o.deliverable ? 'publication:deliverable' : o.kind === 'document' ? 'publication:report' : 'other',
                licence: LICENCES.some(([k]) => k === o.licence?.toLowerCase()) ? o.licence!.toLowerCase() : 'cc-by-4.0', publicationDate: today,
                keywords: o.tags ?? [], notes: COST_ACK, creators: [{ name: '', affiliation: '', orcid: '' }],
              };
              return (
                <li key={o.id} className="row-archival grid grid-cols-1 gap-2 px-4 py-3 md:grid-cols-[6rem_minmax(0,1fr)_auto] md:items-center">
                  <div className="font-mono text-[11px] tracking-[0.06em] text-muted">{o.kind === 'document' ? 'Document' : 'File'}{o.deliverable ? <div>{o.deliverable}</div> : null}</div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">{o.groupCode && <GroupTag code={o.groupCode} color={o.groupColor} />}
                      <Link href={resourceHref(o.kind, o.id)} className="truncate font-medium text-ink hover:underline">{o.title}</Link></div>
                    <div className="mt-1 font-mono text-[11px] text-muted">{o.status === 'approved' ? 'Approved' : 'Final output'} · {o.updatedAt.toISOString().slice(0, 10)}{o.doi ? ` · DOI ${o.doi}` : ''}</div>
                  </div>
                  <div>
                    {active.has(o.id) ? <span className="text-xs text-muted">Deposit in progress</span> : published.has(o.id) ? <span className="font-mono text-[11px] text-success">Deposited · {published.get(o.id)}</span> : o.doi ? <span className="text-xs text-muted">Already has a DOI</span> : (
                      <DepositForm resourceId={o.id} initial={initial} licences={LICENCES} uploadTypes={UPLOAD_TYPES} suggested={suggested}
                        trigger={<button className={btn('outline', 'sm')}><Upload className="h-3.5 w-3.5" />Prepare deposit</button>} />
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
