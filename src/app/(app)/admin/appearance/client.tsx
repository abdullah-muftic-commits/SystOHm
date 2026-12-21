'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { GripVertical, Eye, EyeOff, Save, ImageUp, Trash, House, Sparkles, Inbox, MessagesSquare, Waypoints, CalendarDays, ListChecks, FolderOpen, Gavel, Flag, Network, Users, LayoutTemplate, Database } from 'lucide-react';
import { ActionForm, SubmitButton, useToast } from '@/components/ui-client';
import { Field, Input, btn } from '@/components/ui';
import { saveBranding, saveNavigation, saveModules, saveDashboards } from '../actions';
import { cn } from '@/lib/utils';
import { DEFAULT_TYPEFACE, TYPEFACES, TYPEFACE_KEYS, isTypeface } from '@/lib/typefaces';
import { NAV_ICONS, type NavIcon } from '@/components/icons/nav-icons';

type Branding = { platformName: string; actionName: string; tagline: string; primaryColor: string; accentColor: string; logoText: string; logoDataUrl: string | null; typeface: string };

export function BrandingForm({ b }: { b: Branding }) {
  const [v, setV] = useState(b);
  const [logo, setLogo] = useState<string | null>(b.logoDataUrl);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof Branding) => (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: e.target.value });
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_20rem]">
      <ActionForm action={saveBranding} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Platform name" required><Input name="platformName" value={v.platformName} onChange={set('platformName')} required maxLength={60} /></Field>
          <Field label="Tagline"><Input name="tagline" value={v.tagline} onChange={set('tagline')} maxLength={120} /></Field>
        </div>
        <Field label="Full name of the Action" hint="Used in emails, exports and reports." required><Input name="actionName" value={v.actionName} onChange={set('actionName')} required maxLength={200} /></Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Primary colour" hint="Buttons and links"><div className="flex gap-2"><input type="color" value={v.primaryColor} onChange={set('primaryColor')} className="h-9 w-12 cursor-pointer rounded-lg border border-line" aria-label="Primary colour" /><Input name="primaryColor" value={v.primaryColor} onChange={set('primaryColor')} pattern="#[0-9a-fA-F]{6}" /></div></Field>
          <Field label="Accent colour" hint="Highlights and logo"><div className="flex gap-2"><input type="color" value={v.accentColor} onChange={set('accentColor')} className="h-9 w-12 cursor-pointer rounded-lg border border-line" aria-label="Accent colour" /><Input name="accentColor" value={v.accentColor} onChange={set('accentColor')} pattern="#[0-9a-fA-F]{6}" /></div></Field>
          <Field label="Logo letters" hint="Shown when no image is set"><Input name="logoText" value={v.logoText} onChange={set('logoText')} maxLength={2} required /></Field>
        </div>
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-ink">Typeface</legend>
          <p className="mb-2 text-xs text-muted">Applies to everyone. Each pairing sets the text, heading and data (codes, dates, sizes) faces.</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {TYPEFACE_KEYS.map((k) => {
              const t = TYPEFACES[k]; const on = (isTypeface(v.typeface) ? v.typeface : DEFAULT_TYPEFACE) === k;
              return (
                <label key={k} className={cn('relative flex cursor-pointer flex-col gap-1 rounded-sm border bg-surface p-3 transition-colors duration-200 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring', on ? 'border-primary shadow-[inset_3px_0_0_var(--primary)]' : 'border-line hover:border-line-strong')}>
                  <input type="radio" name="typeface" value={k} checked={on} onChange={() => setV({ ...v, typeface: k })} className="sr-only" />
                  <span className="text-2xl leading-tight text-ink" style={{ fontFamily: t.sample, fontWeight: k === 'classic' || k === 'source' ? 500 : 600 }}>Systems thinking</span>
                  <span className="text-sm font-medium text-ink">{t.label}</span>
                  <span className="text-xs leading-snug text-muted">{t.note}</span>
                </label>
              );
            })}
          </div>
        </fieldset>
        <div>
          <div className="mb-1.5 text-sm font-medium text-ink">Logo image</div>
          <div className="flex flex-wrap items-center gap-2">
            <label className={btn('secondary', 'sm', 'cursor-pointer')}><ImageUp className="h-3.5 w-3.5" />Upload PNG, JPEG or WebP
              <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => {
                const f = e.target.files?.[0]; setErr(null); if (!f) return;
                if (f.size > 200_000) { setErr('Please use an image under 200 KB.'); return; }
                const r = new FileReader(); r.onload = () => setLogo(String(r.result)); r.readAsDataURL(f);
              }} /></label>
            {logo && <button type="button" className={btn('ghost', 'sm')} onClick={() => setLogo(null)}><Trash className="h-3.5 w-3.5" />Remove</button>}
            {err && <span className="text-xs text-danger">{err}</span>}
          </div>
          <input type="hidden" name="logo_data" value={logo && logo !== b.logoDataUrl ? logo : ''} />
          {!logo && b.logoDataUrl && <input type="hidden" name="remove_logo" value="on" />}
        </div>
        <div className="flex justify-end"><SubmitButton><Save className="h-4 w-4" />Save branding</SubmitButton></div>
      </ActionForm>
      <div className="lg:sticky lg:top-24 lg:self-start">
        <div className="mb-2 text-xs font-medium text-muted">Live preview</div>
        <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-lift">
          <div className="flex items-center gap-2.5 border-b border-line p-4">
            {logo ? <img src={logo} alt="" className="h-9 w-9 rounded-xl object-cover" /> :
              <span className="grid h-9 w-9 place-items-center rounded-sm font-display text-lg font-medium text-white transition-colors" style={{ background: v.primaryColor }}>{v.logoText}</span>}
            <span className="leading-tight"><span className="block font-display text-ink">{v.platformName || 'Platform'}</span><span className="block text-[11px] text-muted">{v.tagline}</span></span>
          </div>
          <div className="space-y-3 p-4">
            <div className="rounded-lg px-3 py-2 text-sm font-medium" style={{ background: `color-mix(in oklab, ${v.accentColor} 14%, transparent)`, color: v.accentColor }}>Active menu item</div>
            <button type="button" className="w-full rounded-lg px-4 py-2 text-sm font-medium text-white shadow-sm transition-colors" style={{ background: v.primaryColor }}>Primary button</button>
            <p className="text-sm text-ink-2">A sentence with <span className="underline" style={{ color: v.primaryColor }}>a link</span> in it.</p>
          </div>
        </div>
        <p className="mt-2 text-xs text-muted">Colours apply to the light theme. The dark theme keeps tuned variants for readable contrast.</p>
      </div>
    </div>
  );
}

const NAV_META: Record<string, { label: string; icon: NavIcon; fixed?: boolean }> = {
  home: { label: 'Home', icon: NAV_ICONS.home, fixed: true }, catchup: { label: 'Catch up', icon: NAV_ICONS.catchup }, inbox: { label: 'Inbox', icon: NAV_ICONS.inbox, fixed: true }, messages: { label: 'Messages', icon: NAV_ICONS.messages },
  hub: { label: 'Cross-WG Hub', icon: NAV_ICONS.hub }, calendar: { label: 'Calendar', icon: NAV_ICONS.calendar }, tasks: { label: 'Tasks', icon: NAV_ICONS.tasks }, repository: { label: 'Repository', icon: NAV_ICONS.repository },
  decisions: { label: 'Decisions', icon: NAV_ICONS.decisions }, deliverables: { label: 'Work plan', icon: NAV_ICONS.deliverables }, maps: { label: 'Systems maps', icon: NAV_ICONS.maps }, pages: { label: 'Pages', icon: NAV_ICONS.pages }, databases: { label: 'Databases', icon: NAV_ICONS.databases }, directory: { label: 'People', icon: NAV_ICONS.directory },
};

export function NavigationEditor({ items }: { items: string[] }) {
  const all = Object.keys(NAV_META);
  const [order, setOrder] = useState<string[]>([...items.filter((k) => all.includes(k)), ...all.filter((k) => !items.includes(k))]);
  const [shown, setShown] = useState<Set<string>>(new Set(items.filter((k) => all.includes(k)).concat(['home', 'inbox'])));
  const [drag, setDrag] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  const move = (k: string, to: number) => setOrder((o) => { const n = o.filter((x) => x !== k); n.splice(to, 0, k); return n; });
  return (
    <div>
      <ul className="space-y-1.5">
        {order.map((k, i) => {
          const m = NAV_META[k]; const on = shown.has(k);
          return (
            <li key={k} draggable onDragStart={() => setDrag(k)} onDragEnd={() => setDrag(null)} onDragOver={(e) => { e.preventDefault(); if (drag && drag !== k) move(drag, i); }}
              className={cn('flex items-center gap-3 rounded-xl border bg-surface px-3 py-2 transition-[border-color,opacity,transform]', drag === k ? 'scale-[0.98] border-accent opacity-60' : 'border-line hover:border-line-strong', !on && 'opacity-55')}>
              <button type="button" className="cursor-grab text-muted active:cursor-grabbing" aria-label={`Move ${m.label}`}
                onKeyDown={(e) => { if (e.key === 'ArrowUp' && i > 0) { e.preventDefault(); move(k, i - 1); } if (e.key === 'ArrowDown' && i < order.length - 1) { e.preventDefault(); move(k, i + 1); } }}><GripVertical className="h-4 w-4" /></button>
              <m.icon className="h-4 w-4 text-ink-2" /><span className="flex-1 text-sm text-ink">{m.label}</span>
              {m.fixed ? <span className="text-[11px] text-muted">always shown</span> : (
                <button type="button" onClick={() => setShown((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; })} className={btn('ghost', 'xs')} aria-pressed={on} aria-label={on ? `Hide ${m.label}` : `Show ${m.label}`}>
                  {on ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}{on ? 'Shown' : 'Hidden'}</button>
              )}
            </li>
          );
        })}
      </ul>
      <div className="mt-4 flex items-center justify-between gap-3">
        <p className="text-xs text-muted">Drag, or focus a handle and use ↑ ↓. Hidden items stay reachable by link and search.</p>
        <button className={btn('primary')} disabled={pending} onClick={() => start(async () => { const r = await saveNavigation(order.filter((k) => shown.has(k))); if (!r.ok) toast('error', r.error); else { toast('success', 'Navigation saved'); router.refresh(); } })}><Save className="h-4 w-4" />Save navigation</button>
      </div>
    </div>
  );
}

const MODULES: [string, string, string][] = [
  ['messages', 'Messages', 'Channels, threads and direct messages'], ['hub', 'Cross-WG Hub', 'Collaboration requests between groups'], ['repository', 'Repository', 'Files and references'],
  ['documents', 'Documents', 'Real-time collaborative writing'], ['tasks', 'Tasks & projects', 'Assignments and boards'], ['calendar', 'Calendar & meetings', 'Scheduling, agendas, minutes'],
  ['decisions', 'Decision register', 'Formal decisions and votes'], ['deliverables', 'Work plan', 'Deliverables, milestones, grant periods'], ['directory', 'People directory', 'Profiles and network'],
  ['maps', 'Systems maps', 'Causal loop and stakeholder maps'], ['pages', 'Pages', 'No-code pages built from blocks'], ['databases', 'Custom databases', 'Notion-style structured content'], ['coordination', 'Coordination centre', 'Dashboard for coordinators'],
  ['contributions', 'Contribution records', 'CRediT-based personal records'], ['assistant', 'AI assistant', 'Optional; also needs configuring under Data & privacy'],
];
export function ModulesForm({ modules }: { modules: Record<string, boolean> }) {
  const [on, setOn] = useState(modules);
  return (
    <ActionForm action={saveModules} className="space-y-4">
      <div className="grid gap-2 sm:grid-cols-2">
        {MODULES.map(([k, l, d]) => (
          <label key={k} className={cn('flex cursor-pointer items-center gap-3 rounded-xl border p-3 transition', on[k] !== false ? 'border-line-strong bg-surface' : 'border-dashed border-line bg-surface-2/40')}>
            <span className="min-w-0 flex-1"><span className="block text-sm font-medium text-ink">{l}</span><span className="text-xs text-muted">{d}</span></span>
            <input type="checkbox" name="modules" value={k} checked={on[k] !== false} onChange={(e) => setOn({ ...on, [k]: e.target.checked })} className="peer sr-only" />
            <span aria-hidden className="relative h-6 w-11 shrink-0 rounded-full bg-line-strong transition-colors peer-checked:bg-primary peer-focus-visible:ring-2 peer-focus-visible:ring-primary/40 after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:after:translate-x-5" />
          </label>
        ))}
      </div>
      <p className="text-xs text-muted">Turning a module off hides it from navigation and creation menus. No data is deleted; turning it back on restores everything.</p>
      <div className="flex justify-end"><SubmitButton><Save className="h-4 w-4" />Save modules</SubmitButton></div>
    </ActionForm>
  );
}

const COORD: [string, string][] = [['groups', 'Working Group status cards'], ['stuck', 'Where things are stuck'], ['deadlines', 'Overdue and upcoming deadlines'], ['requests', 'Pending cross-WG requests'],
  ['reviews', 'Deliverables and documents awaiting review'], ['meetings', 'Upcoming meetings'], ['decisions', 'Recently approved decisions'], ['updates', 'Recent Working Group updates']];

function Check({ name, value, label, defaultChecked }: { name: string; value: string; label: string; defaultChecked: boolean }) {
  return (
    <label className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm text-ink-2 transition hover:bg-surface-2">
      <input type="checkbox" name={name} value={value} defaultChecked={defaultChecked} className="h-4 w-4 accent-[var(--primary)]" />{label}
    </label>
  );
}

export function DashboardsForm({ coordination, home, homeWidgets }: { coordination: string[]; home: string[]; homeWidgets: { key: string; label: string }[] }) {
  return (
    <ActionForm action={saveDashboards} className="space-y-4">
      <div className="grid gap-6 md:grid-cols-2">
        <fieldset><legend className="mb-1 text-sm font-medium text-ink">Coordination centre panels</legend>
          <p className="mb-2 text-xs text-muted">Shown to everyone with access to the coordination dashboard.</p>
          {COORD.map(([k, l]) => <Check key={k} name="widgets" value={k} label={l} defaultChecked={coordination.includes(k)} />)}</fieldset>
        <fieldset><legend className="mb-1 text-sm font-medium text-ink">Homepage panels shown by default</legend>
          <p className="mb-2 text-xs text-muted">Applies to members who have not customised their own homepage. Leave all unticked to show everything.</p>
          {homeWidgets.map((w) => <Check key={w.key} name="home" value={w.key} label={w.label} defaultChecked={home.includes(w.key)} />)}</fieldset>
      </div>
      <div className="flex justify-end"><SubmitButton><Save className="h-4 w-4" />Save dashboards</SubmitButton></div>
    </ActionForm>
  );
}
