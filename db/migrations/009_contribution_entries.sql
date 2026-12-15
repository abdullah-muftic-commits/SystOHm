-- Self-recorded contribution entries (section 19): training activities, reviews, methodological
-- resources and other work that the platform cannot observe directly. They belong to the member,
-- who decides whether colleagues may see them. They are records, never scores.
create table if not exists contribution_entries (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references users(id) on delete cascade,
  category     text not null check (category in ('authorship','revision','review','task','meeting','deliverable','cross_wg','training','method','other')),
  title        text not null check (length(title) between 1 and 300),
  description  text check (length(description) <= 4000),
  occurred_on  date not null default current_date,
  group_id     uuid references groups(id) on delete set null,
  resource_id  uuid references resources(id) on delete set null,
  link         text check (link is null or link ~ '^https?://'),
  credit_roles text[] not null default '{}',
  shared       boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists contribution_entries_user_idx on contribution_entries(user_id, occurred_on desc);

alter table contribution_entries enable row level security;
-- The member always sees their own entries. Colleagues see an entry only when the member shared it
-- and, if it points at a resource, only when they may see that resource.
create policy contrib_entries_read on contribution_entries for select using (
  user_id = app.uid()
  or (shared and app.can_see_user(user_id) and (resource_id is null or app.can_view(resource_id)))
);
create policy contrib_entries_write on contribution_entries for all
  using (user_id = app.uid()) with check (user_id = app.uid() and (resource_id is null or app.can_view(resource_id)));
grant select, insert, update, delete on contribution_entries to systohm_app;
