import { requireMember, can } from '@/lib/auth';
import { getSettings } from '@/lib/settings';
import { Card, CardHeader, EmptyState } from '@/components/ui';
import { Palette, ListTree, Blocks, LayoutDashboard } from 'lucide-react';
import { HOME_WIDGETS } from '@/lib/home-widgets';
import { BrandingForm, NavigationEditor, ModulesForm, DashboardsForm } from './client';

export default async function AdminAppearance() {
  const u = await requireMember();
  if (!can(u, 'platform.configure')) return <EmptyState title="Only platform administrators can change the appearance" />;
  const s = await getSettings();
  return (
    <div className="space-y-6">
      <h1 className="font-display text-3xl text-ink">Appearance &amp; navigation</h1>
      <Card><CardHeader icon={<Palette className="text-accent" />} title="Name, logo and colours" subtitle="The visual identity shown in the top bar, sign-in pages, emails and exports." />
        <div className="px-5 pb-5"><BrandingForm b={{ ...s.branding, logoDataUrl: s.branding.logoDataUrl ?? null }} /></div></Card>
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-2">
        <Card><CardHeader icon={<ListTree className="text-primary" />} title="Main navigation" subtitle="Order and visibility of the top bar and More menu items for everyone." />
          <div className="px-5 pb-5"><NavigationEditor items={s.navigation.items} /></div></Card>
        <Card><CardHeader icon={<Blocks className="text-ochre" />} title="Modules" subtitle="Switch whole areas of the application on or off." />
          <div className="px-5 pb-5"><ModulesForm modules={s.modules} /></div></Card>
      </div>
      <Card><CardHeader icon={<LayoutDashboard className="text-info" />} title="Dashboards" subtitle="Which panels appear on the coordination dashboard and, by default, on members’ homepages." />
        <div className="px-5 pb-5"><DashboardsForm coordination={s.dashboards.coordinationWidgets} home={s.dashboards.homeDefault} homeWidgets={HOME_WIDGETS.map((w) => ({ key: w.key, label: w.label }))} /></div></Card>
    </div>
  );
}
