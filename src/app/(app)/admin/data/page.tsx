import { HardDrive, Archive, Bot, Inbox, Download } from 'lucide-react';
import { requireMember, can } from '@/lib/auth';
import { sys } from '@/lib/db';
import { getSettings } from '@/lib/settings';
import Link from 'next/link';
import { Card, CardHeader, Badge, EmptyState, Progress, btn } from '@/components/ui';
import { ago } from '@/lib/time';
import { DataSettingsForm, ArchivalToggle, AiForm, HandleRequest } from './client';

const fmt = (n: number) => (n < 1024 ** 3 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${(n / 1024 ** 3).toFixed(2)} GB`);

export default async function AdminData() {
  const u = await requireMember();
  const cfg = can(u, 'platform.configure'), users = can(u, 'users.manage');
  if (!cfg && !users) return <EmptyState title="Not available" />;
  const s = await getSettings();
  const [st] = await sys<{ bytes: number; files: number; trash: number }[]>`select coalesce(sum(size_bytes), 0)::float as bytes, count(*)::int as files, (select count(*)::int from resources where deleted_at is not null) as trash from file_versions`;
  const requests = users ? await sys<{ id: string; name: string; type: string; details: string | null; status: string; createdAt: Date }[]>`
    select d.id, app.display_name(d.user_id) as name, d.request_type as type, d.details, d.status, d.created_at from data_requests d order by (d.status in ('open','in_progress')) desc, d.created_at desc limit 30` : [];
  const pct = Math.min(100, (st.bytes / (s.storage.quotaGb * 1024 ** 3)) * 100);
  return (
    <div className="space-y-6">
      <h1 className="font-display text-3xl font-semibold text-ink">Data &amp; privacy</h1>
      {cfg && (
        <>
          <Card>
            <CardHeader icon={<HardDrive className="text-primary" />} title="Storage, retention and registration" />
            <div className="px-5 pb-2">
              <div className="mb-1 flex justify-between text-xs text-muted"><span>{fmt(st.bytes)} used by {st.files} file versions</span><span>{s.storage.quotaGb} GB quota</span></div>
              <Progress label="Storage used" value={pct} tone={pct > 85 ? 'danger' : 'accent'} />
              <p className="mt-1 text-xs text-muted">{st.trash} item(s) in the bin.</p>
            </div>
            <div className="px-5 pb-5 pt-3"><DataSettingsForm v={s} /></div>
          </Card>
          <Card><CardHeader icon={<Archive className="text-ochre" />} title="Knowledge continuity" subtitle="Keep the Action's work usable after 22 October 2030." />
            <div className="space-y-3 px-5 pb-5">
              <ArchivalToggle on={s.archival_mode.enabled} />
              <div className="flex flex-wrap gap-2 text-sm">
                <a href="/api/export/workspace" className={btn('secondary', 'sm')}><Download className="h-4 w-4" />Complete workspace export (ZIP)</a>
                <a href="/api/export/workspace?files=0" className={btn('ghost', 'sm')}>Metadata only, without files</a>
                <Link href="/outputs" className={btn('ghost', 'sm')}>Public outputs and Zenodo deposits →</Link>
              </div>
              <p className="text-xs text-muted">The export uses open formats (JSON, CSV, Markdown, HTML, SVG and the original files) and keeps every item’s permanent identifier. It contains what your account can read; each export is recorded in the security audit log.</p>
            </div></Card>
          <Card><CardHeader icon={<Bot className="text-primary" />} title="AI assistant" /><div className="px-5 pb-5"><AiForm v={s.ai} /></div></Card>
        </>
      )}
      {users && (
        <Card id="requests"><CardHeader icon={<Inbox className="text-danger" />} title="Privacy requests" subtitle="Requests for export, correction, restriction or deletion made from Settings → Privacy & data." />
          {requests.length === 0 ? <p className="px-5 pb-5 text-sm text-muted">No requests.</p> : (
            <ul className="divide-y divide-line">{requests.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                <Badge tone={r.status === 'open' ? 'danger' : r.status === 'in_progress' ? 'ochre' : r.status === 'completed' ? 'success' : 'neutral'}>{r.status.replace('_', ' ')}</Badge>
                <span className="min-w-0 flex-1"><span className="font-medium text-ink">{r.name}</span> <span className="text-muted">· {r.type} · {ago(r.createdAt)}</span>{r.details && <span className="block truncate text-xs text-muted">{r.details}</span>}</span>
                {(r.status === 'open' || r.status === 'in_progress') && <HandleRequest id={r.id} type={r.type} />}
              </li>
            ))}</ul>
          )}
        </Card>
      )}
    </div>
  );
}
