import { requireUser, can } from '@/lib/auth';
import { getSettings } from '@/lib/settings';
import { sys } from '@/lib/db';
import { Shell } from '@/components/shell/shell';
import { RealtimeProvider } from '@/components/shell/realtime';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const settings = await getSettings();
  const [counts] = await sys<{ notifications: number; mentions: number; requests: number }[]>`
    select (select count(*)::int from notifications where user_id = ${user.id} and read_at is null) as notifications,
           (select count(*)::int from mentions where mentioned_user_id = ${user.id} and read_at is null) as mentions,
           (select count(*)::int from collab_request_people p join collab_requests c on c.resource_id = p.request_id
              where p.user_id = ${user.id} and p.side = 'responder' and c.request_status in ('open','acknowledged','awaiting_input')) as requests`;
  const allGroups = user.isGuest ? [] : await sys<{ id: string; slug: string; code: string; name: string; color: string; kind: string }[]>`
    select id, slug, code, name, color, kind::text from groups where archived_at is null order by sort_order, code`;
  const myIds = new Set(user.groups.map((g) => g.groupId));
  const coordIds = new Set(user.coordinatorAccess.map((c) => c.groupId));
  return (
    <RealtimeProvider userId={user.id}>
      {/* Administrator-chosen brand colours (light theme; the dark theme keeps contrast-tuned variants). */}
      {(/^#[0-9a-fA-F]{6}$/.test(settings.branding.primaryColor) && /^#[0-9a-fA-F]{6}$/.test(settings.branding.accentColor)) && (
        <style>{`:root:not(.dark){--primary:${settings.branding.primaryColor};--primary-hover:color-mix(in oklab,${settings.branding.primaryColor} 82%,black);--primary-soft:color-mix(in oklab,${settings.branding.primaryColor} 12%,white);--accent:${settings.branding.accentColor};--accent-soft:color-mix(in oklab,${settings.branding.accentColor} 16%,white)}`}</style>
      )}
      <Shell
        user={{ id: user.id, name: user.name, email: user.email, isGuest: user.isGuest, isDemo: user.isDemo, roleKeys: user.roleKeys, browserNotifications: user.browserNotifications }}
        branding={settings.branding}
        navigation={settings.navigation.items}
        modules={settings.modules}
        archival={settings.archival_mode.enabled}
        demoMode={process.env.DEMO_MODE === 'true'}
        counts={counts}
        groups={allGroups.map((g) => ({ ...g, mine: myIds.has(g.id), role: user.groups.find((m) => m.groupId === g.id)?.role ?? null, coord: coordIds.has(g.id) }))}
        flags={{
          coordination: can(user, 'coordination.dashboard'),
          outputs: can(user, 'outputs.deposit'),
          assistant: settings.ai.enabled && can(user, 'ai.use'),
          admin: ['platform.configure', 'users.manage', 'roles.manage', 'groups.manage', 'security.audit_view', 'system.health', 'users.invite', 'templates.manage'].some((p) => can(user, p)),
        }}
      >
        {children}
      </Shell>
    </RealtimeProvider>
  );
}
