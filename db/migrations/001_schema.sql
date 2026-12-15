-- SystOHm Connect — core relational schema
-- All timestamps are timestamptz (stored as UTC). Ownership and access scope are explicit on every resource.

create extension if not exists citext;
create extension if not exists pg_trgm;

create schema if not exists app;

-- ---------------------------------------------------------------------------
-- Enumerations
-- ---------------------------------------------------------------------------
create type user_status   as enum ('invited','pending_approval','active','suspended','deactivated');
create type group_kind    as enum ('wg','committee','network');
create type group_role    as enum ('leader','co_leader','member','observer');
create type resource_kind as enum ('document','file','folder','channel','task','project','meeting','decision',
                                   'deliverable','milestone','map','announcement','collab_request','page','database');
create type visibility    as enum ('private','project','group','selected_groups','action','external');
create type access_level  as enum ('none','view','comment','edit','manage');

-- ---------------------------------------------------------------------------
-- Platform configuration (no-code administration) with full history
-- ---------------------------------------------------------------------------
create table platform_settings (
  key         text primary key,
  value       jsonb not null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid
);

create table config_history (
  id          bigserial primary key,
  key         text not null,
  old_value   jsonb,
  new_value   jsonb,
  changed_by  uuid,
  changed_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- People
-- ---------------------------------------------------------------------------
create table institutions (
  id       uuid primary key default gen_random_uuid(),
  name     text not null,
  country  text,
  website  text,
  unique (name, country)
);

create table users (
  id                 uuid primary key default gen_random_uuid(),
  email              citext not null unique,
  password_hash      text,
  status             user_status not null default 'pending_approval',
  is_guest           boolean not null default false,
  guest_expires_at   timestamptz,
  mfa_enabled        boolean not null default false,
  mfa_secret         text,
  mfa_recovery_codes text[],
  failed_logins      int not null default 0,
  locked_until       timestamptz,
  created_at         timestamptz not null default now(),
  approved_at        timestamptz,
  approved_by        uuid references users(id),
  deactivated_at     timestamptz,
  last_seen_at       timestamptz,
  previous_seen_at   timestamptz,
  catch_up_from      timestamptz,
  is_demo            boolean not null default false
);

create table profiles (
  user_id              uuid primary key references users(id) on delete cascade,
  full_name            text not null,
  academic_title       text,
  avatar_key           text,
  institution_id       uuid references institutions(id),
  country              text,
  discipline           text,
  research_interests   text[] not null default '{}',
  expertise            text[] not null default '{}',
  skills               text[] not null default '{}',
  languages            text[] not null default '{}',
  responsibilities     text,
  orcid                text check (orcid is null or orcid ~ '^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$'),
  website              text,
  links                jsonb not null default '[]',
  timezone             text not null default 'Europe/Brussels',
  bio                  text,
  available_for_collab boolean not null default false,
  -- per-field visibility: {"email":"members"|"groups"|"private", ...}
  field_visibility     jsonb not null default '{"email":"members","orcid":"members","website":"members","links":"members","bio":"members","languages":"members"}',
  search_vector        tsvector,
  updated_at           timestamptz not null default now()
);
create index profiles_search_idx on profiles using gin (search_vector);
create index profiles_name_trgm on profiles using gin (full_name gin_trgm_ops);

create table user_preferences (
  user_id               uuid primary key references users(id) on delete cascade,
  theme                 text not null default 'system',
  email_notifications   boolean not null default true,
  browser_notifications boolean not null default false,
  digest                text not null default 'daily' check (digest in ('off','daily','weekly')),
  quiet_hours           jsonb not null default '{"enabled":false,"start":"20:00","end":"08:00"}',
  notification_types    jsonb not null default '{}',
  home_layout           jsonb,
  updated_at            timestamptz not null default now()
);

create table sessions (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references users(id) on delete cascade,
  token_hash    text not null unique,
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null,
  last_used_at  timestamptz not null default now(),
  mfa_verified  boolean not null default false,
  ip            text,
  user_agent    text,
  revoked_at    timestamptz
);
create index sessions_user_idx on sessions(user_id);

create table auth_tokens (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid references users(id) on delete cascade,
  email       citext not null,
  purpose     text not null check (purpose in ('magic_link','password_reset')),
  token_hash  text not null unique,
  expires_at  timestamptz not null,
  used_at     timestamptz,
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Groups (Working Groups, Management Committee, YRI network, …) and roles
-- ---------------------------------------------------------------------------
create table groups (
  id           uuid primary key default gen_random_uuid(),
  slug         text not null unique check (slug ~ '^[a-z0-9-]+$'),
  kind         group_kind not null default 'wg',
  code         text not null,
  name         text not null,
  description  text,
  objectives   text,
  color        text not null default '#2F6B5E',
  icon         text,
  sort_order   int not null default 0,
  settings     jsonb not null default '{}',
  archived_at  timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table group_memberships (
  group_id          uuid not null references groups(id) on delete cascade,
  user_id           uuid not null references users(id) on delete cascade,
  role              group_role not null default 'member',
  responsibilities  text,
  joined_at         timestamptz not null default now(),
  added_by          uuid references users(id),
  primary key (group_id, user_id)
);
create index group_memberships_user_idx on group_memberships(user_id);

create table roles (
  id           uuid primary key default gen_random_uuid(),
  key          text not null unique,
  name         text not null,
  description  text,
  scope        text not null default 'action' check (scope in ('action','group')),
  permissions  text[] not null default '{}',
  is_system    boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table user_roles (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references users(id) on delete cascade,
  role_id     uuid not null references roles(id) on delete cascade,
  group_id    uuid references groups(id) on delete cascade,
  granted_by  uuid references users(id),
  granted_at  timestamptz not null default now(),
  expires_at  timestamptz
);
create unique index user_roles_unique on user_roles(user_id, role_id, coalesce(group_id, '00000000-0000-0000-0000-000000000000'));

-- Explicit, configurable coordinator access to group workspaces
create table coordinator_access (
  user_id           uuid not null references users(id) on delete cascade,
  group_id          uuid not null references groups(id) on delete cascade,
  level             text not null default 'read' check (level in ('read','full')),
  include_internal  boolean not null default false,
  granted_by        uuid references users(id),
  granted_at        timestamptz not null default now(),
  primary key (user_id, group_id)
);

create table invitations (
  id                uuid primary key default gen_random_uuid(),
  email             citext not null,
  full_name         text,
  token_hash        text not null unique,
  invited_by        uuid references users(id),
  group_id          uuid references groups(id) on delete set null,
  group_role        group_role not null default 'member',
  role_keys         text[] not null default '{}',
  is_guest          boolean not null default false,
  guest_expires_at  timestamptz,
  guest_resource_ids uuid[] not null default '{}',
  message           text,
  requires_approval boolean not null default true,
  status            text not null default 'pending' check (status in ('pending','accepted','revoked','expired')),
  expires_at        timestamptz not null,
  created_at        timestamptz not null default now(),
  accepted_at       timestamptz,
  accepted_user_id  uuid references users(id)
);
create index invitations_email_idx on invitations(email);

-- ---------------------------------------------------------------------------
-- Resources: one row per shareable object (documents, files, tasks, meetings …)
-- Provides stable identifiers, unified permissions, search, links and audit.
-- ---------------------------------------------------------------------------
create table resources (
  id                   uuid primary key default gen_random_uuid(),
  kind                 resource_kind not null,
  title                text not null check (length(title) between 1 and 500),
  description          text,
  owner_group_id       uuid references groups(id),
  project_id           uuid references resources(id) on delete set null,
  parent_id            uuid references resources(id) on delete set null,
  visibility           visibility not null default 'group',
  member_level         access_level not null default 'edit' check (member_level in ('view','comment','edit')),
  action_level         access_level not null default 'view' check (action_level in ('view','comment','edit')),
  status               text not null default 'working',
  category             text,
  tags                 text[] not null default '{}',
  metadata             jsonb not null default '{}',
  citation             text,
  doi                  text,
  licence              text,
  data_classification  text not null default 'internal',
  locked               boolean not null default false,
  pinned               boolean not null default false,
  created_by           uuid references users(id),
  created_at           timestamptz not null default now(),
  updated_by           uuid references users(id),
  updated_at           timestamptz not null default now(),
  archived_at          timestamptz,
  deleted_at           timestamptz,
  deleted_by           uuid references users(id),
  search_text          text,
  search_vector        tsvector
);
create index resources_kind_idx on resources(kind);
create index resources_group_idx on resources(owner_group_id);
create index resources_parent_idx on resources(parent_id);
create index resources_project_idx on resources(project_id);
create index resources_search_idx on resources using gin (search_vector);
create index resources_title_trgm on resources using gin (title gin_trgm_ops);
create index resources_updated_idx on resources(updated_at desc);

-- Groups a resource is shared with (no copies are ever made)
create table resource_groups (
  resource_id  uuid not null references resources(id) on delete cascade,
  group_id     uuid not null references groups(id) on delete cascade,
  level        access_level not null default 'view' check (level in ('view','comment','edit')),
  added_by     uuid references users(id),
  added_at     timestamptz not null default now(),
  primary key (resource_id, group_id)
);
create index resource_groups_group_idx on resource_groups(group_id);

-- Explicit per-user grants (also the only route for guests)
create table resource_grants (
  resource_id  uuid not null references resources(id) on delete cascade,
  user_id      uuid not null references users(id) on delete cascade,
  level        access_level not null check (level <> 'none'),
  can_share    boolean not null default false,
  can_approve  boolean not null default false,
  granted_by   uuid references users(id),
  granted_at   timestamptz not null default now(),
  expires_at   timestamptz,
  primary key (resource_id, user_id)
);
create index resource_grants_user_idx on resource_grants(user_id);

create table project_members (
  project_id  uuid not null references resources(id) on delete cascade,
  user_id     uuid not null references users(id) on delete cascade,
  role        text not null default 'member' check (role in ('lead','member')),
  added_at    timestamptz not null default now(),
  primary key (project_id, user_id)
);
create index project_members_user_idx on project_members(user_id);

create table resource_links (
  id          uuid primary key default gen_random_uuid(),
  from_id     uuid not null references resources(id) on delete cascade,
  to_id       uuid not null references resources(id) on delete cascade,
  relation    text not null default 'related',
  created_by  uuid references users(id),
  created_at  timestamptz not null default now(),
  unique (from_id, to_id, relation),
  check (from_id <> to_id)
);
create index resource_links_to_idx on resource_links(to_id);

create table bookmarks (
  user_id      uuid not null references users(id) on delete cascade,
  resource_id  uuid not null references resources(id) on delete cascade,
  created_at   timestamptz not null default now(),
  primary key (user_id, resource_id)
);

create table recent_views (
  user_id      uuid not null references users(id) on delete cascade,
  resource_id  uuid not null references resources(id) on delete cascade,
  viewed_at    timestamptz not null default now(),
  primary key (user_id, resource_id)
);

create table subscriptions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references users(id) on delete cascade,
  resource_id  uuid references resources(id) on delete cascade,
  group_id     uuid references groups(id) on delete cascade,
  created_at   timestamptz not null default now(),
  check ((resource_id is null) <> (group_id is null))
);
create unique index subscriptions_unique on subscriptions(user_id, coalesce(resource_id, group_id));

-- ---------------------------------------------------------------------------
-- Documents, versions, collaborative state, comments, contributors
-- ---------------------------------------------------------------------------
create table documents (
  resource_id     uuid primary key references resources(id) on delete cascade,
  content_json    jsonb,
  ydoc_state      bytea,
  template_key    text,
  word_count      int not null default 0,
  last_edited_by  uuid references users(id),
  last_edited_at  timestamptz,
  approved_version_id uuid,
  review_requested_at timestamptz,
  review_requested_by uuid references users(id)
);

create table document_versions (
  id              uuid primary key default gen_random_uuid(),
  resource_id     uuid not null references resources(id) on delete cascade,
  version_number  int not null,
  name            text,
  kind            text not null default 'auto' check (kind in ('auto','named','restore','approval','import','initial')),
  content_json    jsonb not null,
  ydoc_state      bytea,
  restored_from   uuid references document_versions(id),
  created_by      uuid references users(id),
  created_at      timestamptz not null default now(),
  unique (resource_id, version_number)
);

create table document_contributors (
  resource_id         uuid not null references resources(id) on delete cascade,
  user_id             uuid not null references users(id) on delete cascade,
  first_contributed   timestamptz not null default now(),
  last_contributed    timestamptz not null default now(),
  edit_sessions       int not null default 1,
  primary key (resource_id, user_id)
);

create table comments (
  id            uuid primary key default gen_random_uuid(),
  resource_id   uuid not null references resources(id) on delete cascade,
  parent_id     uuid references comments(id) on delete cascade,
  anchor_id     text,
  anchor_text   text,
  kind          text not null default 'comment' check (kind in ('comment','review','suggestion')),
  body          text not null,
  created_by    uuid references users(id),
  created_at    timestamptz not null default now(),
  edited_at     timestamptz,
  resolved_at   timestamptz,
  resolved_by   uuid references users(id),
  deleted_at    timestamptz
);
create index comments_resource_idx on comments(resource_id);

-- ---------------------------------------------------------------------------
-- Repository files (blob storage is S3-compatible or local; DB holds metadata)
-- ---------------------------------------------------------------------------
create table file_versions (
  id              uuid primary key default gen_random_uuid(),
  resource_id     uuid not null references resources(id) on delete cascade,
  version_number  int not null,
  storage_key     text not null,
  filename        text not null,
  mime_type       text not null,
  size_bytes      bigint not null check (size_bytes >= 0),
  sha256          text not null,
  scan_status     text not null default 'pending' check (scan_status in ('pending','clean','infected','not_scanned','error')),
  extracted_text  text,
  change_note     text,
  uploaded_by     uuid references users(id),
  uploaded_at     timestamptz not null default now(),
  unique (resource_id, version_number)
);
create index file_versions_sha_idx on file_versions(sha256);

create table files (
  resource_id         uuid primary key references resources(id) on delete cascade,
  current_version_id  uuid references file_versions(id),
  allow_download      boolean not null default true
);

-- ---------------------------------------------------------------------------
-- Communication
-- ---------------------------------------------------------------------------
create table channels (
  resource_id   uuid primary key references resources(id) on delete cascade,
  channel_type  text not null default 'topic' check (channel_type in ('topic','dm','group_dm','request','meeting','hub')),
  topic         text,
  dm_key        text unique
);

create table channel_members (
  channel_id    uuid not null references resources(id) on delete cascade,
  user_id       uuid not null references users(id) on delete cascade,
  last_read_at  timestamptz not null default now(),
  muted         boolean not null default false,
  primary key (channel_id, user_id)
);

create table messages (
  id              uuid primary key default gen_random_uuid(),
  channel_id      uuid not null references resources(id) on delete cascade,
  thread_root_id  uuid references messages(id) on delete cascade,
  author_id       uuid references users(id),
  body            text not null,
  is_question     boolean not null default false,
  answered_at     timestamptz,
  pinned          boolean not null default false,
  attachments     uuid[] not null default '{}',
  converted_to    uuid references resources(id) on delete set null,
  created_at      timestamptz not null default now(),
  edited_at       timestamptz,
  deleted_at      timestamptz,
  search_vector   tsvector generated always as (to_tsvector('english', body)) stored
);
create index messages_channel_idx on messages(channel_id, created_at);
create index messages_thread_idx on messages(thread_root_id);
create index messages_search_idx on messages using gin (search_vector);

create table message_reactions (
  message_id  uuid not null references messages(id) on delete cascade,
  user_id     uuid not null references users(id) on delete cascade,
  emoji       text not null check (length(emoji) <= 32),
  created_at  timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);

create table message_drafts (
  user_id         uuid not null references users(id) on delete cascade,
  channel_id      uuid not null references resources(id) on delete cascade,
  thread_root_id  uuid,
  body            text not null,
  updated_at      timestamptz not null default now()
);
create unique index message_drafts_unique on message_drafts(user_id, channel_id, coalesce(thread_root_id, '00000000-0000-0000-0000-000000000000'));

create table polls (
  id           uuid primary key default gen_random_uuid(),
  message_id   uuid not null unique references messages(id) on delete cascade,
  question     text not null,
  options      text[] not null check (array_length(options, 1) between 2 and 20),
  multiple     boolean not null default false,
  anonymous    boolean not null default false,
  closes_at    timestamptz,
  created_at   timestamptz not null default now()
);

create table poll_votes (
  poll_id     uuid not null references polls(id) on delete cascade,
  user_id     uuid not null references users(id) on delete cascade,
  option_idx  int not null,
  voted_at    timestamptz not null default now(),
  primary key (poll_id, user_id, option_idx)
);

create table mentions (
  id                 uuid primary key default gen_random_uuid(),
  mentioned_user_id  uuid not null references users(id) on delete cascade,
  mentioned_by       uuid references users(id),
  resource_id        uuid references resources(id) on delete cascade,
  message_id         uuid references messages(id) on delete cascade,
  comment_id         uuid references comments(id) on delete cascade,
  excerpt            text,
  created_at         timestamptz not null default now(),
  read_at            timestamptz
);
create index mentions_user_idx on mentions(mentioned_user_id, read_at);

-- ---------------------------------------------------------------------------
-- Announcements
-- ---------------------------------------------------------------------------
create table announcements (
  resource_id    uuid primary key references resources(id) on delete cascade,
  body           text not null,
  importance     text not null default 'normal' check (importance in ('normal','important','urgent')),
  target_role_keys text[] not null default '{}',
  publish_at     timestamptz not null default now(),
  published_at   timestamptz,
  requires_ack   boolean not null default false,
  send_email     boolean not null default false,
  email_sent_at  timestamptz,
  expires_at     timestamptz
);

create table announcement_acks (
  announcement_id  uuid not null references resources(id) on delete cascade,
  user_id          uuid not null references users(id) on delete cascade,
  acked_at         timestamptz not null default now(),
  primary key (announcement_id, user_id)
);

-- ---------------------------------------------------------------------------
-- Work plan: grant periods, milestones, deliverables, projects, tasks
-- ---------------------------------------------------------------------------
create table grant_periods (
  id         uuid primary key default gen_random_uuid(),
  code       text not null unique,
  name       text not null,
  starts_on  date not null,
  ends_on    date not null,
  notes      text,
  check (ends_on >= starts_on)
);

create table deliverables (
  resource_id           uuid primary key references resources(id) on delete cascade,
  code                  text not null unique,
  responsible_group_id  uuid references groups(id),
  responsible_user_id   uuid references users(id),
  due_date              date,
  grant_period_id       uuid references grant_periods(id),
  progress_method       text not null default 'tasks' check (progress_method in ('tasks','milestones','manual')),
  manual_progress       int check (manual_progress between 0 and 100),
  final_output_id       uuid references resources(id) on delete set null,
  official_source       text,
  is_official           boolean not null default false
);

create table deliverable_contributors (
  deliverable_id  uuid not null references resources(id) on delete cascade,
  user_id         uuid not null references users(id) on delete cascade,
  credit_roles    text[] not null default '{}',
  primary key (deliverable_id, user_id)
);

create table milestones (
  resource_id      uuid primary key references resources(id) on delete cascade,
  code             text,
  due_date         date not null,
  achieved_at      timestamptz,
  grant_period_id  uuid references grant_periods(id),
  deliverable_id   uuid references resources(id) on delete set null
);

create table projects (
  resource_id  uuid primary key references resources(id) on delete cascade,
  starts_on    date,
  ends_on      date,
  lead_id      uuid references users(id),
  is_cross_group boolean not null default false
);

create table tasks (
  resource_id       uuid primary key references resources(id) on delete cascade,
  task_status       text not null default 'planned',
  priority          text not null default 'normal',
  responsible_id    uuid references users(id),
  start_date        date,
  due_date          date,
  completed_at      timestamptz,
  completed_by      uuid references users(id),
  recurrence        text check (recurrence in ('weekly','biweekly','monthly','quarterly')),
  milestone_id      uuid references resources(id) on delete set null,
  deliverable_id    uuid references resources(id) on delete set null,
  parent_task_id    uuid references resources(id) on delete cascade,
  origin_id         uuid references resources(id) on delete set null,
  origin_message_id uuid references messages(id) on delete set null,
  checklist         jsonb not null default '[]',
  reminder_sent_at  timestamptz,
  sort_order        double precision not null default 0
);
create index tasks_due_idx on tasks(due_date);
create index tasks_responsible_idx on tasks(responsible_id);

create table task_assignees (
  task_id   uuid not null references resources(id) on delete cascade,
  user_id   uuid not null references users(id) on delete cascade,
  primary key (task_id, user_id)
);
create index task_assignees_user_idx on task_assignees(user_id);

create table task_dependencies (
  task_id        uuid not null references resources(id) on delete cascade,
  depends_on_id  uuid not null references resources(id) on delete cascade,
  primary key (task_id, depends_on_id),
  check (task_id <> depends_on_id)
);

-- Generic dependencies between groups, projects and deliverables (coordination map)
create table resource_dependencies (
  id          uuid primary key default gen_random_uuid(),
  from_id     uuid not null references resources(id) on delete cascade,
  to_id       uuid not null references resources(id) on delete cascade,
  note        text,
  status      text not null default 'open' check (status in ('open','resolved','blocked')),
  created_by  uuid references users(id),
  created_at  timestamptz not null default now(),
  unique (from_id, to_id)
);

-- ---------------------------------------------------------------------------
-- Meetings and calendar
-- ---------------------------------------------------------------------------
create table meetings (
  resource_id     uuid primary key references resources(id) on delete cascade,
  meeting_type    text not null default 'wg' check (meeting_type in ('wg','cross_wg','mc','conference','workshop','training_school','stsm','deadline','other')),
  starts_at       timestamptz,
  ends_at         timestamptz,
  all_day         boolean not null default false,
  timezone        text not null default 'Europe/Brussels',
  location        text,
  video_url       text,
  agenda_doc_id   uuid references resources(id) on delete set null,
  minutes_doc_id  uuid references resources(id) on delete set null,
  meeting_status  text not null default 'scheduled' check (meeting_status in ('planning','scheduled','held','cancelled')),
  ical_uid        text not null default gen_random_uuid()::text,
  check (ends_at is null or starts_at is null or ends_at >= starts_at)
);
create index meetings_starts_idx on meetings(starts_at);

create table meeting_participants (
  meeting_id  uuid not null references resources(id) on delete cascade,
  user_id     uuid not null references users(id) on delete cascade,
  rsvp        text not null default 'invited' check (rsvp in ('invited','yes','no','maybe')),
  attended    boolean,
  role        text not null default 'participant' check (role in ('organiser','participant','optional')),
  primary key (meeting_id, user_id)
);

create table meeting_agenda_items (
  id                  uuid primary key default gen_random_uuid(),
  meeting_id          uuid not null references resources(id) on delete cascade,
  position            int not null default 0,
  title               text not null,
  notes               text,
  owner_id            uuid references users(id),
  duration_minutes    int,
  source_resource_id  uuid references resources(id) on delete set null,
  outcome             text
);

create table meeting_time_options (
  id          uuid primary key default gen_random_uuid(),
  meeting_id  uuid not null references resources(id) on delete cascade,
  starts_at   timestamptz not null,
  ends_at     timestamptz not null
);

create table meeting_time_votes (
  option_id     uuid not null references meeting_time_options(id) on delete cascade,
  user_id       uuid not null references users(id) on delete cascade,
  availability  text not null check (availability in ('yes','maybe','no')),
  primary key (option_id, user_id)
);

-- ---------------------------------------------------------------------------
-- Decision register
-- ---------------------------------------------------------------------------
create table decisions (
  resource_id             uuid primary key references resources(id) on delete cascade,
  decision_type           text not null default 'group' check (decision_type in ('informal','group','mc','core_group')),
  decision_body           text not null,
  rationale               text,
  outcome                 text,
  decision_status         text not null default 'draft' check (decision_status in ('draft','consultation','voting','approved','rejected','superseded','amended','withdrawn')),
  decided_on              date,
  proposed_by_user        uuid references users(id),
  proposed_by_group       uuid references groups(id),
  meeting_id              uuid references resources(id) on delete set null,
  supersedes_id           uuid references resources(id) on delete set null,
  implementation_owner_id uuid references users(id),
  voting_closes_at        timestamptz,
  procedure_note          text
);

create table decision_votes (
  decision_id  uuid not null references resources(id) on delete cascade,
  user_id      uuid not null references users(id) on delete cascade,
  vote         text not null check (vote in ('for','against','abstain')),
  comment      text,
  voted_at     timestamptz not null default now(),
  primary key (decision_id, user_id)
);

-- ---------------------------------------------------------------------------
-- Cross-WG collaboration requests
-- ---------------------------------------------------------------------------
create table collab_requests (
  resource_id            uuid primary key references resources(id) on delete cascade,
  requesting_group_id    uuid not null references groups(id),
  request_type           text not null default 'input' check (request_type in ('input','expertise','review','joint_work','dependency','resource')),
  expected_contribution  text,
  priority               text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  due_date               date,
  request_status         text not null default 'open' check (request_status in ('open','acknowledged','in_progress','awaiting_input','responded','completed','declined','cancelled')),
  outcome                text,
  channel_id             uuid references resources(id) on delete set null,
  closed_at              timestamptz
);

create table collab_request_targets (
  request_id       uuid not null references resources(id) on delete cascade,
  group_id         uuid not null references groups(id) on delete cascade,
  response_status  text not null default 'pending' check (response_status in ('pending','accepted','declined','responded')),
  primary key (request_id, group_id)
);

create table collab_request_people (
  request_id  uuid not null references resources(id) on delete cascade,
  user_id     uuid not null references users(id) on delete cascade,
  side        text not null check (side in ('requester','responder')),
  primary key (request_id, user_id, side)
);

-- ---------------------------------------------------------------------------
-- Systems thinking maps, workspace pages, custom databases, templates
-- ---------------------------------------------------------------------------
create table maps (
  resource_id  uuid primary key references resources(id) on delete cascade,
  map_type     text not null default 'causal_loop' check (map_type in ('causal_loop','concept','stakeholder','system','framework','workflow','brainstorm')),
  ydoc_state   bytea,
  snapshot     jsonb not null default '{"nodes":[],"edges":[]}',
  updated_at   timestamptz not null default now()
);

create table map_versions (
  id          uuid primary key default gen_random_uuid(),
  resource_id uuid not null references resources(id) on delete cascade,
  name        text,
  snapshot    jsonb not null,
  created_by  uuid references users(id),
  created_at  timestamptz not null default now()
);

create table pages (
  resource_id    uuid primary key references resources(id) on delete cascade,
  icon           text,
  cover          text,
  layout         jsonb not null default '{"blocks":[]}',
  draft_layout   jsonb,
  nav_position   double precision not null default 0,
  show_in_nav    boolean not null default true
);

create table page_revisions (
  id          uuid primary key default gen_random_uuid(),
  page_id     uuid not null references resources(id) on delete cascade,
  layout      jsonb not null,
  title       text,
  saved_by    uuid references users(id),
  saved_at    timestamptz not null default now()
);

create table databases (
  resource_id  uuid primary key references resources(id) on delete cascade,
  icon         text,
  fields       jsonb not null default '[]',
  views        jsonb not null default '[]'
);

create table db_records (
  id           uuid primary key default gen_random_uuid(),
  database_id  uuid not null references resources(id) on delete cascade,
  values       jsonb not null default '{}',
  position     double precision not null default 0,
  created_by   uuid references users(id),
  created_at   timestamptz not null default now(),
  updated_by   uuid references users(id),
  updated_at   timestamptz not null default now()
);
create index db_records_db_idx on db_records(database_id);

create table templates (
  id           uuid primary key default gen_random_uuid(),
  kind         text not null check (kind in ('document','page','map','database')),
  key          text not null unique,
  name         text not null,
  description  text,
  content      jsonb not null,
  is_system    boolean not null default false,
  archived_at  timestamptz,
  created_by   uuid references users(id),
  created_at   timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Contributions (CRediT), notifications, activity, audit, jobs, email, GDPR
-- ---------------------------------------------------------------------------
create table contribution_credits (
  id            uuid primary key default gen_random_uuid(),
  resource_id   uuid not null references resources(id) on delete cascade,
  user_id       uuid not null references users(id) on delete cascade,
  credit_role   text not null,
  note          text,
  recorded_by   uuid references users(id),
  recorded_at   timestamptz not null default now(),
  unique (resource_id, user_id, credit_role)
);

create table notifications (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references users(id) on delete cascade,
  type         text not null,
  title        text not null,
  body         text,
  resource_id  uuid references resources(id) on delete cascade,
  link         text,
  actor_id     uuid references users(id),
  group_key    text,
  count        int not null default 1,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  read_at      timestamptz,
  emailed_at   timestamptz
);
create index notifications_user_idx on notifications(user_id, read_at, updated_at desc);
create unique index notifications_group_unread on notifications(user_id, group_key) where read_at is null and group_key is not null;

create table activity_events (
  id           bigserial primary key,
  actor_id     uuid references users(id),
  verb         text not null,
  resource_id  uuid references resources(id) on delete cascade,
  group_id     uuid references groups(id) on delete cascade,
  summary      text not null,
  data         jsonb not null default '{}',
  created_at   timestamptz not null default now()
);
create index activity_created_idx on activity_events(created_at desc);
create index activity_resource_idx on activity_events(resource_id);
create index activity_group_idx on activity_events(group_id);

create table audit_log (
  id             bigserial primary key,
  event_id       uuid not null unique default gen_random_uuid(),
  occurred_at    timestamptz not null default clock_timestamp(),
  actor_id       uuid,
  actor_name     text,
  event_type     text not null,
  security       boolean not null default false,
  resource_id    uuid,
  resource_title text,
  group_id       uuid,
  project_id     uuid,
  old_value      jsonb,
  new_value      jsonb,
  version_id     uuid,
  ip             text,
  prev_hash      text,
  hash           text not null default ''
);
create index audit_occurred_idx on audit_log(occurred_at desc);
create index audit_resource_idx on audit_log(resource_id);
create index audit_actor_idx on audit_log(actor_id);
create index audit_type_idx on audit_log(event_type);

create table jobs (
  id            bigserial primary key,
  kind          text not null,
  payload       jsonb not null default '{}',
  run_at        timestamptz not null default now(),
  attempts      int not null default 0,
  max_attempts  int not null default 5,
  locked_at     timestamptz,
  locked_by     text,
  done_at       timestamptz,
  failed_at     timestamptz,
  last_error    text,
  dedupe_key    text,
  created_at    timestamptz not null default now()
);
create index jobs_pending_idx on jobs(run_at) where done_at is null and failed_at is null;
create unique index jobs_dedupe_idx on jobs(dedupe_key) where dedupe_key is not null and done_at is null and failed_at is null;

create table email_outbox (
  id          uuid primary key default gen_random_uuid(),
  to_email    citext not null,
  subject     text not null,
  text_body   text not null,
  html_body   text,
  kind        text not null default 'notification',
  status      text not null default 'queued' check (status in ('queued','sent','failed','captured')),
  error       text,
  created_at  timestamptz not null default now(),
  sent_at     timestamptz
);

create table data_requests (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references users(id) on delete cascade,
  request_type text not null check (request_type in ('export','deletion','rectification','restriction')),
  details      text,
  status       text not null default 'open' check (status in ('open','in_progress','completed','rejected')),
  created_at   timestamptz not null default now(),
  handled_by   uuid references users(id),
  handled_at   timestamptz,
  resolution   text
);

create table rate_limits (
  key          text primary key,
  window_start timestamptz not null,
  count        int not null
);
