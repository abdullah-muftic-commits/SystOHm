import type { AdminSection } from './nav';

/** Sections are listed only for people who hold the matching permission; each page and action checks again on the server. */
export function adminSections(perms: (p: string) => boolean): AdminSection[] {
  const cfg = perms('platform.configure');
  return [
    { key: 'overview', href: '/admin', label: 'Overview', hint: 'Health, approvals and recent changes', show: true },
    { key: 'users', href: '/admin/users', label: 'People & invitations', hint: 'Approve, invite, suspend, assign roles', show: perms('users.manage') || perms('users.invite') },
    { key: 'groups', href: '/admin/groups', label: 'Working Groups', hint: 'Create, rename, reorder and archive groups', show: perms('groups.manage') },
    { key: 'roles', href: '/admin/roles', label: 'Roles & permissions', hint: 'Permission matrix and coordinator access', show: perms('roles.manage') || perms('roles.assign_coordination') },
    { key: 'appearance', href: '/admin/appearance', label: 'Appearance & navigation', hint: 'Name, logo, colours, menu, modules', show: cfg },
    { key: 'content', href: '/admin/content', label: 'Content & workflows', hint: 'Categories, metadata, task statuses, approvals', show: cfg },
    { key: 'email', href: '/admin/email', label: 'Email & notifications', hint: 'Templates and delivery', show: cfg || perms('system.health') },
    { key: 'data', href: '/admin/data', label: 'Data & privacy', hint: 'Storage, retention, archival, AI, requests', show: cfg || perms('users.manage') },
    { key: 'templates', href: '/admin/templates', label: 'Templates', hint: 'Application-wide templates', show: perms('templates.manage') },
    { key: 'pages', href: '/admin/pages', label: 'Public pages', hint: 'Privacy notice, help, guest welcome', show: cfg },
    { key: 'history', href: '/admin/history', label: 'Change history', hint: 'Every configuration change, with restore', show: cfg },
    { key: 'audit', href: '/audit', label: 'Audit log', hint: 'Append-only audit trail', show: perms('security.audit_view') },
  ].filter((s) => s.show).map(({ show: _s, ...s }) => s as AdminSection);
}

export const ADMIN_PERMS = ['platform.configure', 'users.manage', 'users.invite', 'roles.manage', 'roles.assign_coordination', 'groups.manage', 'security.audit_view', 'system.health', 'templates.manage'];

