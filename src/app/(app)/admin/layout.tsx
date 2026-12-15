import { Shield } from 'lucide-react';
import { requireMember, can } from '@/lib/auth';
import { EmptyState } from '@/components/ui';
import { AdminNav } from './nav';
import { adminSections, ADMIN_PERMS } from './sections';

export const metadata = { title: 'Administration' };

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const u = await requireMember();
  if (!ADMIN_PERMS.some((p) => can(u, p))) {
    return <div className="mx-auto max-w-2xl pt-10"><EmptyState icon={<Shield className="h-8 w-8" />} title="Administration is limited to authorised people">If you need to change how the platform works, contact a platform administrator.</EmptyState></div>;
  }
  return (
    <div className="mx-auto max-w-7xl">
      <div className="mb-6 flex items-center gap-3 animate-fade-in">
        <span className="grid h-10 w-10 place-items-center rounded-sm bg-primary text-primary-fg"><Shield className="h-5 w-5" /></span>
        <div><div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Administration</div>
          <p className="text-sm text-ink-2">Change how the platform works — no code needed. Every change is recorded and can be traced.</p></div>
      </div>
      <div className="grid gap-8 lg:grid-cols-[14rem_1fr]">
        <aside className="lg:sticky lg:top-20 lg:self-start"><AdminNav sections={adminSections((p) => can(u, p))} /></aside>
        <div className="min-w-0 animate-rise">{children}</div>
      </div>
    </div>
  );
}
