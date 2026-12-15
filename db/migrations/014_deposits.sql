-- Deposits of approved outputs in public repositories (Zenodo). A deposit is prepared by someone holding
-- the 'outputs.deposit' permission who can read the item; creating a Zenodo draft and recording the
-- published DOI are separate, audited human steps. Nothing is ever published automatically.
update roles set permissions = array_append(permissions, 'outputs.deposit')
 where key in ('chair', 'vice_chair') and not ('outputs.deposit' = any(permissions));

create table if not exists deposits (
  id              uuid primary key default gen_random_uuid(),
  resource_id     uuid not null references resources(id) on delete cascade,
  repository      text not null default 'zenodo' check (repository in ('zenodo')),
  status          text not null default 'prepared' check (status in ('prepared','draft_created','published','withdrawn')),
  metadata        jsonb not null,
  remote_id       text,
  remote_url      text,
  doi             text,
  created_by      uuid not null references users(id),
  created_at      timestamptz not null default now(),
  updated_by      uuid references users(id),
  updated_at      timestamptz not null default now()
);
create index if not exists deposits_resource_idx on deposits(resource_id);

alter table deposits enable row level security;
create policy deposits_read on deposits for select using (app.has_perm('outputs.deposit') and app.can_view(resource_id));
create policy deposits_write on deposits for all
  using (app.has_perm('outputs.deposit') and app.can_view(resource_id))
  with check (app.has_perm('outputs.deposit') and app.can_view(resource_id) and coalesce(updated_by, created_by) = app.uid());
grant select, insert, update on deposits to systohm_app;
