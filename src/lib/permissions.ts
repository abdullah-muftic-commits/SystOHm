/**
 * Permission catalogue. The authoritative enforcement is in PostgreSQL (db/migrations/002_security.sql)
 * and in server actions; these definitions drive the visual permission matrix and UI hints.
 */
export const ACTION_PERMISSIONS = [
  { key: 'platform.configure', group: 'Platform', label: 'Configure platform', help: 'Branding, modules, navigation, categories, workflows, email templates.' },
  { key: 'users.manage', group: 'Platform', label: 'Manage accounts', help: 'Approve, suspend, deactivate and reactivate accounts.' },
  { key: 'users.invite', group: 'Platform', label: 'Invite members', help: 'Send platform invitations, including CSV bulk invitations.' },
  { key: 'roles.manage', group: 'Platform', label: 'Manage roles', help: 'Create custom roles and assign any role.' },
  { key: 'roles.assign_coordination', group: 'Leadership', label: 'Assign coordination roles', help: 'Appoint Action-wide Coordinators and set their group access.' },
  { key: 'groups.manage', group: 'Platform', label: 'Manage Working Groups', help: 'Create, rename, archive groups and appoint leaders.' },
  { key: 'security.audit_view', group: 'Platform', label: 'View security audit log', help: 'Search and export the complete audit trail.' },
  { key: 'system.health', group: 'Platform', label: 'System health & storage', help: 'Storage use, backups, jobs and email delivery status.' },
  { key: 'templates.manage', group: 'Platform', label: 'Manage templates', help: 'Create and archive application-wide templates.' },
  { key: 'content.confidential_access', group: 'Sensitive', label: 'Confidential content access', help: 'Read any resource, including private ones. Every use is written to the audit log.' },
  { key: 'announcements.publish_action', group: 'Leadership', label: 'Publish Action-wide announcements', help: 'Formal announcements to every member.' },
  { key: 'decisions.approve_mc', group: 'Leadership', label: 'Record MC decisions', help: 'Record formal Management Committee decisions.' },
  { key: 'deliverables.manage', group: 'Leadership', label: 'Manage work plan', help: 'Configure grant periods, milestones and deliverables.' },
  { key: 'oversight.view_operational', group: 'Leadership', label: 'Oversight of operational records', help: 'View tasks, meetings, deliverables and decisions of every group (not documents or conversations).' },
  { key: 'coordination.dashboard', group: 'Coordination', label: 'Coordination centre', help: 'Open the Action-wide coordination dashboard.' },
  { key: 'coordination.reports', group: 'Coordination', label: 'Coordination reports', help: 'Generate weekly, monthly and grant-period reports.' },
  { key: 'coordination.access_groups', group: 'Coordination', label: 'Access authorised group workspaces', help: 'Enter group workspaces listed in the coordinator access table.' },
  { key: 'coordination.manage_requests', group: 'Coordination', label: 'Manage collaboration requests', help: 'Create and manage any cross-WG collaboration request.' },
  { key: 'knowledge.manage', group: 'Coordination', label: 'Maintain Action knowledge base', help: 'Create and edit Action-wide resources.' },
  { key: 'yri.coordinate', group: 'Community', label: 'Coordinate YRI activities', help: 'Publish YRI announcements and organise networking.' },
  { key: 'outputs.deposit', group: 'Leadership', label: 'Deposit approved outputs', help: 'Prepare Zenodo deposits of approved outputs the person can read. Publishing on Zenodo remains a manual step.' },
  { key: 'ai.use', group: 'Community', label: 'Use the AI assistant', help: 'Only when the assistant has been enabled and configured.' },
] as const;

export const GROUP_PERMISSIONS = [
  { key: 'group.manage_workspace', label: 'Customise workspace', help: 'Edit pages, navigation, pins.' },
  { key: 'group.manage_members', label: 'Manage members', help: 'Add members and send invitations.' },
  { key: 'group.publish_updates', label: 'Publish group announcements', help: '' },
  { key: 'group.approve_documents', label: 'Approve documents', help: 'Formally approve and lock documents.' },
  { key: 'group.assign_tasks', label: 'Assign tasks', help: '' },
  { key: 'group.manage_meetings', label: 'Organise meetings', help: '' },
] as const;

export type ActionPermission = (typeof ACTION_PERMISSIONS)[number]['key'];
export type GroupPermission = (typeof GROUP_PERMISSIONS)[number]['key'];

export const LEVELS = ['none', 'view', 'comment', 'edit', 'manage'] as const;
export type Level = (typeof LEVELS)[number];
export const levelName = (n: number): Level => LEVELS[Math.max(0, Math.min(4, n))];

export const VISIBILITY_OPTIONS = [
  { value: 'private', label: 'Private', help: 'Only you and people you add.' },
  { value: 'project', label: 'Project team', help: 'Members of the selected project.' },
  { value: 'group', label: 'Working Group', help: 'Members of the owning group.' },
  { value: 'selected_groups', label: 'Selected groups', help: 'The owning group plus groups you choose.' },
  { value: 'action', label: 'Whole Action', help: 'Every member of the Action.' },
  { value: 'external', label: 'Group + external guests', help: 'The owning group and guests you explicitly add.' },
] as const;
