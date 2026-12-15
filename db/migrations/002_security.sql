-- SystOHm Connect — permission functions, row-level security, audit protection, search triggers.
--
-- Every request from a signed-in user runs inside a transaction that executes
--   SET LOCAL ROLE systohm_app;  SELECT set_config('app.user_id', <verified id>, true);
-- so the policies below are enforced by PostgreSQL itself, not by the user interface.

-- ---------------------------------------------------------------------------
-- Identity helpers
-- ---------------------------------------------------------------------------
create or replace function app.uid() returns uuid language sql stable as $$
  select nullif(current_setting('app.user_id', true), '')::uuid
$$;

create or replace function app.lvl(a access_level) returns int language sql immutable as $$
  select case a when 'view' then 1 when 'comment' then 2 when 'edit' then 3 when 'manage' then 4 else 0 end
$$;

create or replace function app.user_ok(u uuid) returns boolean
language sql stable security definer set search_path = public, app as $$
  select exists (
    select 1 from users
     where id = u and status = 'active'
       and (not is_guest or guest_expires_at is null or guest_expires_at > now()))
$$;

create or replace function app.is_guest_u(u uuid) returns boolean
language sql stable security definer set search_path = public, app as $$
  select coalesce((select is_guest from users where id = u), true)
$$;

create or replace function app.is_member_u(u uuid) returns boolean
language sql stable security definer set search_path = public, app as $$
  select app.user_ok(u) and not app.is_guest_u(u)
$$;

create or replace function app.is_member() returns boolean language sql stable as $$
  select app.is_member_u(app.uid())
$$;

create or replace function app.has_perm_u(u uuid, p text) returns boolean
language sql stable security definer set search_path = public, app as $$
  select app.is_member_u(u) and exists (
    select 1 from user_roles ur join roles r on r.id = ur.role_id
     where ur.user_id = u and ur.group_id is null
       and (ur.expires_at is null or ur.expires_at > now())
       and p = any(r.permissions))
$$;

create or replace function app.has_perm(p text) returns boolean language sql stable as $$
  select app.has_perm_u(app.uid(), p)
$$;

create or replace function app.group_role_u(u uuid, g uuid) returns group_role
language sql stable security definer set search_path = public, app as $$
  select m.role from group_memberships m join groups gr on gr.id = m.group_id
   where m.group_id = g and m.user_id = u and app.user_ok(u)
$$;

create or replace function app.is_group_leader_u(u uuid, g uuid) returns boolean language sql stable as $$
  select coalesce(app.group_role_u(u, g) in ('leader','co_leader'), false)
$$;

create or replace function app.is_group_leader(g uuid) returns boolean language sql stable as $$
  select app.is_group_leader_u(app.uid(), g)
$$;

create or replace function app.is_group_member(g uuid) returns boolean language sql stable as $$
  select app.group_role_u(app.uid(), g) is not null
$$;

-- Group-scoped permission: leaders hold every group permission implicitly;
-- other members may receive group-scoped custom roles.
create or replace function app.has_group_perm_u(u uuid, g uuid, p text) returns boolean
language sql stable security definer set search_path = public, app as $$
  select app.is_member_u(u) and (
    app.is_group_leader_u(u, g)
    or exists (select 1 from user_roles ur join roles r on r.id = ur.role_id
                where ur.user_id = u and ur.group_id = g
                  and (ur.expires_at is null or ur.expires_at > now())
                  and p = any(r.permissions)))
$$;

create or replace function app.has_group_perm(g uuid, p text) returns boolean language sql stable as $$
  select app.has_group_perm_u(app.uid(), g, p)
$$;

-- Coordinator access to a group: returns 0 none, 1 read, 3 full; include_internal is returned separately.
create or replace function app.coord_level_u(u uuid, g uuid, internal boolean) returns int
language sql stable security definer set search_path = public, app as $$
  select coalesce((
    select case when ca.level = 'full' then 3 else 1 end
      from coordinator_access ca
     where ca.user_id = u and ca.group_id = g
       and (not internal or ca.include_internal)
       and app.has_perm_u(u, 'coordination.access_groups')), 0)
$$;

create or replace function app.setting_bool(k text) returns boolean
language sql stable security definer set search_path = public, app as $$
  select coalesce((select (value->>'enabled')::boolean from platform_settings where key = k), false)
$$;

-- ---------------------------------------------------------------------------
-- The central access function: effective level of user u on resource rid.
-- 0 none · 1 view · 2 comment · 3 edit · 4 manage
-- ---------------------------------------------------------------------------
create or replace function app.level_for(rid uuid, u uuid) returns int
language plpgsql stable security definer set search_path = public, app as $$
declare
  usr record;
  r   record;
  lvl int := 0;
  t   int;
  gr  group_role;
  coord_ok boolean;
begin
  if u is null or rid is null then return 0; end if;
  select status, is_guest, guest_expires_at into usr from users where id = u;
  if not found or usr.status <> 'active' then return 0; end if;
  if usr.is_guest and usr.guest_expires_at is not null and usr.guest_expires_at <= now() then return 0; end if;

  select id, kind, visibility, owner_group_id, project_id, parent_id, created_by,
         member_level, action_level, deleted_at, locked
    into r from resources where id = rid;
  if not found then return 0; end if;

  -- 1. Explicit grants on the resource or any ancestor container (folders, projects, channels).
  with recursive chain(id, parent_id, depth) as (
      select r.id, r.parent_id, 0
    union all
      select p.id, p.parent_id, c.depth + 1
        from resources p join chain c on p.id = c.parent_id
       where c.depth < 12
  )
  select max(app.lvl(g.level)) into t
    from resource_grants g join chain c on c.id = g.resource_id
   where g.user_id = u and (g.expires_at is null or g.expires_at > now());
  lvl := coalesce(t, 0);

  -- 2. Explicit involvement (assignment) — applies to members only.
  if not usr.is_guest then
    if r.created_by = u then lvl := 4; end if;

    if r.kind = 'task' and exists (select 1 from tasks tk where tk.resource_id = rid and tk.responsible_id = u
                                   union all select 1 from task_assignees ta where ta.task_id = rid and ta.user_id = u) then
      lvl := greatest(lvl, 3);
    end if;
    if r.kind = 'meeting' and exists (select 1 from meeting_participants mp where mp.meeting_id = rid and mp.user_id = u) then
      lvl := greatest(lvl, 2);
    end if;
    if r.kind = 'collab_request' and exists (select 1 from collab_request_people cp where cp.request_id = rid and cp.user_id = u) then
      lvl := greatest(lvl, 3);
    end if;
    if r.kind = 'deliverable' and exists (select 1 from deliverables d where d.resource_id = rid and d.responsible_user_id = u) then
      lvl := greatest(lvl, 4);
    end if;

    -- 3. Audience defined by visibility.
    if r.visibility <> 'private' then
      if r.owner_group_id is not null then
        gr := app.group_role_u(u, r.owner_group_id);
        if gr in ('leader','co_leader') then
          lvl := greatest(lvl, case when r.visibility = 'project' then 1 else 4 end);
        elsif gr is not null and r.visibility <> 'project' then
          lvl := greatest(lvl, case when gr = 'observer' then 1 else app.lvl(r.member_level) end);
        end if;
      end if;

      if r.visibility = 'project' then
        select case when pm.role = 'lead' then 4 else app.lvl(r.member_level) end into t
          from project_members pm
         where pm.project_id = coalesce(r.project_id, case when r.kind = 'project' then r.id end)
           and pm.user_id = u;
        lvl := greatest(lvl, coalesce(t, 0));
      end if;

      if r.visibility in ('selected_groups','action') then
        select max(case when gm.role = 'observer' then 1 else app.lvl(rg.level) end) into t
          from resource_groups rg
          join group_memberships gm on gm.group_id = rg.group_id and gm.user_id = u
         where rg.resource_id = rid;
        lvl := greatest(lvl, coalesce(t, 0));
      end if;

      if r.visibility = 'action' then
        lvl := greatest(lvl, app.lvl(r.action_level));
      end if;

      -- 4. Action-wide Coordinator: only for groups explicitly authorised in coordinator_access.
      coord_ok := app.has_perm_u(u, 'coordination.access_groups');
      if coord_ok then
        if r.visibility = 'action' then
          lvl := greatest(lvl, case when app.has_perm_u(u, 'knowledge.manage') then 3 else 1 end);
        elsif r.visibility in ('group','external') and r.owner_group_id is not null then
          lvl := greatest(lvl, app.coord_level_u(u, r.owner_group_id, true));
        elsif r.visibility = 'selected_groups' then
          select max(app.coord_level_u(u, x.g, false)) into t from (
            select r.owner_group_id as g union select rg.group_id from resource_groups rg where rg.resource_id = rid) x
           where x.g is not null;
          lvl := greatest(lvl, coalesce(t, 0));
        elsif r.visibility = 'project' and r.owner_group_id is not null then
          lvl := greatest(lvl, least(app.coord_level_u(u, r.owner_group_id, true), 1));
        end if;
      end if;

      -- 5. Oversight of operational records (Chair, Vice-Chair): never documents, files or conversations.
      if r.kind in ('task','meeting','deliverable','milestone','decision','collab_request','project','announcement')
         and r.visibility in ('group','selected_groups','external','action')
         and app.has_perm_u(u, 'oversight.view_operational') then
        lvl := greatest(lvl, 1);
      end if;
    end if;

    -- 6. Explicit, separately granted and audited confidential-content permission (read only).
    if lvl = 0 and app.has_perm_u(u, 'content.confidential_access') then
      lvl := 1;
    end if;
  end if;

  -- Trash: only managers can see deleted resources (to restore them).
  if r.deleted_at is not null and lvl < 4 then return 0; end if;
  -- Locked (approved) resources cannot be edited until a manager unlocks them.
  if r.locked and lvl = 3 then lvl := 2; end if;
  -- Read-only archival mode for the whole platform.
  if lvl > 1 and app.setting_bool('archival_mode') then lvl := 1; end if;
  return lvl;
end
$$;

create or replace function app.resource_level(rid uuid) returns int language sql stable as $$
  select app.level_for(rid, app.uid())
$$;
create or replace function app.can_view(rid uuid) returns boolean language sql stable as $$
  select app.level_for(rid, app.uid()) >= 1
$$;
create or replace function app.can_comment(rid uuid) returns boolean language sql stable as $$
  select app.level_for(rid, app.uid()) >= 2
$$;
create or replace function app.can_edit(rid uuid) returns boolean language sql stable as $$
  select app.level_for(rid, app.uid()) >= 3
$$;
create or replace function app.can_manage(rid uuid) returns boolean language sql stable as $$
  select app.level_for(rid, app.uid()) >= 4
$$;

-- True when the only route to a resource is the confidential-access override (used for audit logging).
create or replace function app.access_is_override(rid uuid) returns boolean
language plpgsql stable security definer set search_path = public, app as $$
declare l int; begin
  if not app.has_perm('content.confidential_access') then return false; end if;
  -- Temporarily evaluate without the override by checking the explicit routes.
  l := app.level_for(rid, app.uid());
  return l = 1 and not exists (
    select 1 from resources r where r.id = rid and (
      r.created_by = app.uid()
      or exists (select 1 from resource_grants g where g.resource_id = rid and g.user_id = app.uid())
      or (r.visibility <> 'private' and r.owner_group_id is not null and app.is_group_member(r.owner_group_id) and r.visibility <> 'project')
      or (r.visibility = 'action')
      or (r.visibility in ('selected_groups') and exists (select 1 from resource_groups rg join group_memberships gm on gm.group_id = rg.group_id where rg.resource_id = rid and gm.user_id = app.uid()))
      or exists (select 1 from project_members pm where pm.project_id = coalesce(r.project_id, r.id) and pm.user_id = app.uid())
    ));
end $$;

-- Whether a resource may be created in a given scope by the current user.
create or replace function app.can_create(g uuid, vis visibility, k resource_kind, parent uuid) returns boolean
language plpgsql stable security definer set search_path = public, app as $$
declare u uuid := app.uid(); gr group_role;
begin
  if not app.user_ok(u) then return false; end if;
  if app.setting_bool('archival_mode') then return false; end if;
  if parent is not null and app.level_for(parent, u) >= 3 then return true; end if;
  if app.is_guest_u(u) then return false; end if;
  if vis = 'private' and g is null then return true; end if;
  if app.has_perm_u(u, 'coordination.manage_requests') and k in ('collab_request','channel','project','meeting','document','page') then return true; end if;
  if app.has_perm_u(u, 'deliverables.manage') and k in ('deliverable','milestone','meeting','decision') then return true; end if;
  if app.has_perm_u(u, 'announcements.publish_action') and k = 'announcement' then return true; end if;
  if app.has_perm_u(u, 'knowledge.manage') then return true; end if;
  if g is null then
    return vis = 'private' or k in ('collab_request');
  end if;
  gr := app.group_role_u(u, g);
  if gr is not null and gr <> 'observer' then return true; end if;
  if app.coord_level_u(u, g, false) = 3 then return true; end if;
  return false;
end $$;

-- Who may see whom. Members see members; guests see only people they work with.
create or replace function app.can_see_user(x uuid) returns boolean
language sql stable security definer set search_path = public, app as $$
  select x = app.uid()
      or (app.is_member() and exists (select 1 from users where id = x and status in ('active','suspended','deactivated')))
      or (app.user_ok(app.uid()) and app.is_guest_u(app.uid()) and (
            exists (select 1 from resource_grants g where g.user_id = app.uid() and g.granted_by = x)
         or exists (select 1 from resource_grants g join resources r on r.id = g.resource_id
                     where g.user_id = app.uid() and r.created_by = x)
         or exists (select 1 from meeting_participants a join meeting_participants b on a.meeting_id = b.meeting_id
                     where a.user_id = app.uid() and b.user_id = x)))
$$;

create or replace function app.display_name(x uuid) returns text
language sql stable security definer set search_path = public, app as $$
  select coalesce(nullif(trim(coalesce(p.academic_title || ' ', '') || p.full_name), ''), 'Former member')
    from profiles p where p.user_id = x
$$;

-- ---------------------------------------------------------------------------
-- Audit trail: append-only, hash-chained, server-timestamped, actor from verified session.
-- ---------------------------------------------------------------------------
create or replace function app.audit_chain() returns trigger language plpgsql as $$
declare prev text;
begin
  perform pg_advisory_xact_lock(424242);
  select hash into prev from audit_log order by id desc limit 1;
  new.occurred_at := clock_timestamp();
  new.prev_hash := prev;
  new.hash := encode(sha256(convert_to(concat_ws('|',
      coalesce(prev, 'genesis'), new.event_id::text, to_char(new.occurred_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US'),
      coalesce(new.actor_id::text, ''), new.event_type, coalesce(new.resource_id::text, ''),
      coalesce(new.old_value::text, ''), coalesce(new.new_value::text, '')), 'UTF8')), 'hex');
  return new;
end $$;

create trigger audit_log_chain before insert on audit_log for each row execute function app.audit_chain();

create or replace function app.audit_immutable() returns trigger language plpgsql as $$
begin
  raise exception 'audit_log is append-only: % is not permitted', tg_op using errcode = 'insufficient_privilege';
end $$;
create trigger audit_log_no_update before update or delete on audit_log for each row execute function app.audit_immutable();
create trigger audit_log_no_truncate before truncate on audit_log for each statement execute function app.audit_immutable();

create or replace function app.audit(
  p_event text, p_resource uuid default null, p_group uuid default null,
  p_old jsonb default null, p_new jsonb default null, p_version uuid default null,
  p_security boolean default false, p_ip text default null) returns uuid
language plpgsql volatile security definer set search_path = public, app as $$
declare
  eid uuid := gen_random_uuid();
  r record;
begin
  select title, owner_group_id, project_id into r from resources where id = p_resource;
  insert into audit_log(event_id, actor_id, actor_name, event_type, security, resource_id, resource_title,
                        group_id, project_id, old_value, new_value, version_id, ip)
  values (eid, app.uid(), coalesce(app.display_name(app.uid()), 'System'), p_event, p_security, p_resource, r.title,
          coalesce(p_group, r.owner_group_id), r.project_id, p_old, p_new, p_version, p_ip);
  return eid;
end $$;

create or replace function app.verify_audit_chain() returns table(ok boolean, checked bigint, first_bad_id bigint)
language plpgsql stable security definer set search_path = public, app as $$
declare rec record; prev text := null; n bigint := 0; expected text;
begin
  for rec in select * from audit_log order by id loop
    n := n + 1;
    expected := encode(sha256(convert_to(concat_ws('|',
      coalesce(prev, 'genesis'), rec.event_id::text, to_char(rec.occurred_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US'),
      coalesce(rec.actor_id::text, ''), rec.event_type, coalesce(rec.resource_id::text, ''),
      coalesce(rec.old_value::text, ''), coalesce(rec.new_value::text, '')), 'UTF8')), 'hex');
    if rec.hash <> expected or rec.prev_hash is distinct from prev then
      return query select false, n, rec.id; return;
    end if;
    prev := rec.hash;
  end loop;
  return query select true, n, null::bigint;
end $$;

-- Activity feed (ordinary, permission-filtered — separate from the audit log)
create or replace function app.activity(p_verb text, p_resource uuid, p_group uuid, p_summary text, p_data jsonb default '{}')
returns void language sql volatile security definer set search_path = public, app as $$
  insert into activity_events(actor_id, verb, resource_id, group_id, summary, data)
  values (app.uid(), p_verb, p_resource,
          coalesce(p_group, (select owner_group_id from resources where id = p_resource)), p_summary, p_data)
$$;

-- Notifications: only delivered when the recipient may see the resource, and combined by group_key.
create or replace function app.notify(p_user uuid, p_type text, p_title text, p_body text, p_resource uuid,
                                      p_link text, p_group_key text default null)
returns void language plpgsql volatile security definer set search_path = public, app as $$
begin
  if p_user is null or p_user = app.uid() then return; end if;
  if not app.user_ok(p_user) then return; end if;
  if p_resource is not null and app.level_for(p_resource, p_user) < 1 then return; end if;
  if p_group_key is not null then
    update notifications set count = count + 1, updated_at = now(), title = p_title, body = p_body, actor_id = app.uid()
     where user_id = p_user and group_key = p_group_key and read_at is null;
    if found then return; end if;
  end if;
  insert into notifications(user_id, type, title, body, resource_id, link, actor_id, group_key)
  values (p_user, p_type, p_title, p_body, p_resource, p_link, app.uid(), p_group_key);
end $$;

-- ---------------------------------------------------------------------------
-- Guard rails on resources: changing who can access requires manage level.
-- ---------------------------------------------------------------------------
create or replace function app.resources_guard() returns trigger language plpgsql as $$
begin
  if current_user = 'systohm_app' then
    if (new.visibility, new.owner_group_id, new.member_level, new.action_level, new.deleted_at, new.locked, new.created_by)
       is distinct from (old.visibility, old.owner_group_id, old.member_level, old.action_level, old.deleted_at, old.locked, old.created_by) then
      if app.level_for(old.id, app.uid()) < 4 then
        raise exception 'Changing access, ownership, lock or deletion state requires manage permission'
          using errcode = 'insufficient_privilege';
      end if;
      if new.created_by is distinct from old.created_by then
        raise exception 'The creator of a resource cannot be changed' using errcode = 'insufficient_privilege';
      end if;
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger resources_guard before update on resources for each row execute function app.resources_guard();

-- Grants to resources may only be given by managers or holders of a share-capable grant.
create or replace function app.can_share(rid uuid) returns boolean
language sql stable security definer set search_path = public, app as $$
  select app.level_for(rid, app.uid()) >= 4
      or exists (select 1 from resource_grants g where g.resource_id = rid and g.user_id = app.uid() and g.can_share
                 and (g.expires_at is null or g.expires_at > now()))
$$;

-- ---------------------------------------------------------------------------
-- Search vectors
-- ---------------------------------------------------------------------------
create or replace function app.resources_search() returns trigger language plpgsql as $$
begin
  new.search_vector :=
      setweight(to_tsvector('english', coalesce(new.title, '')), 'A')
   || setweight(to_tsvector('english', coalesce(new.description, '') || ' ' || coalesce(array_to_string(new.tags, ' '), '') || ' ' || coalesce(new.category, '') || ' ' || coalesce(new.doi, '')), 'B')
   || setweight(to_tsvector('english', left(coalesce(new.search_text, ''), 500000)), 'C');
  return new;
end $$;
create trigger resources_search before insert or update of title, description, tags, category, doi, search_text
  on resources for each row execute function app.resources_search();

create or replace function app.profiles_search() returns trigger language plpgsql as $$
begin
  new.search_vector :=
      setweight(to_tsvector('simple', coalesce(new.full_name, '')), 'A')
   || setweight(to_tsvector('english', coalesce(new.discipline, '') || ' ' || array_to_string(new.expertise, ' ') || ' ' || array_to_string(new.research_interests, ' ')), 'B')
   || setweight(to_tsvector('english', array_to_string(new.skills, ' ') || ' ' || array_to_string(new.languages, ' ') || ' ' || coalesce(new.country, '') || ' ' || coalesce(new.bio, '')), 'C');
  new.updated_at := now();
  return new;
end $$;
create trigger profiles_search before insert or update on profiles for each row execute function app.profiles_search();

-- ---------------------------------------------------------------------------
-- Member directory view with per-field privacy applied
-- ---------------------------------------------------------------------------
create or replace function app.field_visible(owner uuid, fv jsonb, field text) returns boolean
language sql stable security definer set search_path = public, app as $$
  select owner = app.uid() or case coalesce(fv->>field, 'members')
    when 'private' then false
    when 'groups'  then exists (select 1 from group_memberships a join group_memberships b on a.group_id = b.group_id
                                 where a.user_id = owner and b.user_id = app.uid())
    else app.is_member() end
$$;

create or replace view member_directory as
select u.id, u.status, u.is_guest, u.created_at, u.last_seen_at,
       case when app.field_visible(u.id, p.field_visibility, 'email') then u.email::text end as email,
       p.full_name, p.academic_title, p.avatar_key, p.institution_id, i.name as institution, p.country,
       p.discipline, p.research_interests, p.expertise, p.skills,
       case when app.field_visible(u.id, p.field_visibility, 'languages') then p.languages else '{}' end as languages,
       p.responsibilities,
       case when app.field_visible(u.id, p.field_visibility, 'orcid') then p.orcid end as orcid,
       case when app.field_visible(u.id, p.field_visibility, 'website') then p.website end as website,
       case when app.field_visible(u.id, p.field_visibility, 'links') then p.links else '[]' end as links,
       case when app.field_visible(u.id, p.field_visibility, 'bio') then p.bio end as bio,
       p.timezone, p.available_for_collab, p.search_vector
  from users u join profiles p on p.user_id = u.id
  left join institutions i on i.id = p.institution_id
 where app.can_see_user(u.id);

-- ---------------------------------------------------------------------------
-- Row-level security policies
-- ---------------------------------------------------------------------------
grant usage on schema public, app to systohm_app;
grant execute on all functions in schema app to systohm_app;
grant select, insert, update, delete on all tables in schema public to systohm_app;
grant usage, select on all sequences in schema public to systohm_app;

-- Secrets and system tables are not available to the request role at all.
revoke all on sessions, auth_tokens, jobs, email_outbox, rate_limits, config_history from systohm_app;
revoke all on users from systohm_app;
grant select (id, status, is_guest, guest_expires_at, created_at, last_seen_at, mfa_enabled, is_demo) on users to systohm_app;
revoke all on audit_log from systohm_app;
grant select on audit_log to systohm_app;
revoke insert, update, delete on platform_settings, roles, user_roles, coordinator_access, groups, invitations, institutions from systohm_app;
grant insert on institutions to systohm_app;
grant select on member_directory to systohm_app;

alter table users enable row level security;
create policy users_read on users for select using (app.can_see_user(id));

alter table profiles enable row level security;
create policy profiles_read on profiles for select using (app.can_see_user(user_id));
create policy profiles_write on profiles for update using (user_id = app.uid()) with check (user_id = app.uid());

alter table user_preferences enable row level security;
create policy prefs_own on user_preferences for all using (user_id = app.uid()) with check (user_id = app.uid());

alter table institutions enable row level security;
create policy institutions_read on institutions for select using (app.user_ok(app.uid()));
create policy institutions_insert on institutions for insert with check (app.is_member());

alter table platform_settings enable row level security;
create policy settings_read on platform_settings for select using (app.user_ok(app.uid()));

alter table groups enable row level security;
create policy groups_read on groups for select using (app.user_ok(app.uid()));

alter table group_memberships enable row level security;
create policy gm_read on group_memberships for select using (app.is_member() or user_id = app.uid());

alter table roles enable row level security;
create policy roles_read on roles for select using (app.is_member());
alter table user_roles enable row level security;
create policy user_roles_read on user_roles for select using (app.is_member() or user_id = app.uid());
alter table coordinator_access enable row level security;
create policy coord_read on coordinator_access for select using (app.is_member());

alter table invitations enable row level security;
create policy invitations_read on invitations for select using (
  invited_by = app.uid() or app.has_perm('users.manage') or app.has_perm('users.invite')
  or (group_id is not null and app.has_group_perm(group_id, 'group.manage_members')));

-- Resources
alter table resources enable row level security;
create policy resources_read   on resources for select using (app.can_view(id));
create policy resources_insert on resources for insert with check (created_by = app.uid() and app.can_create(owner_group_id, visibility, kind, parent_id));
create policy resources_update on resources for update using (app.can_edit(id)) with check (true);

-- Child tables keyed by resource_id: read with view, write with edit.
do $$
declare t text;
begin
  foreach t in array array['documents','document_versions','files','file_versions','channels','announcements',
                           'deliverables','milestones','projects','tasks','meetings','decisions','collab_requests',
                           'maps','map_versions','pages','databases'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy %I on %I for select using (app.can_view(resource_id))', t || '_read', t);
    execute format('create policy %I on %I for insert with check (app.can_edit(resource_id))', t || '_insert', t);
    execute format('create policy %I on %I for update using (app.can_edit(resource_id)) with check (app.can_edit(resource_id))', t || '_update', t);
  end loop;
end $$;
-- Version histories are never rewritten by the request role.
revoke update, delete on document_versions, file_versions, map_versions, page_revisions from systohm_app;

alter table page_revisions enable row level security;
create policy page_revisions_read on page_revisions for select using (app.can_view(page_id));
create policy page_revisions_insert on page_revisions for insert with check (app.can_edit(page_id) and saved_by = app.uid());

alter table db_records enable row level security;
create policy db_records_read on db_records for select using (app.can_view(database_id));
create policy db_records_write on db_records for all using (app.can_edit(database_id)) with check (app.can_edit(database_id));

alter table document_contributors enable row level security;
create policy doc_contrib_read on document_contributors for select using (app.can_view(resource_id));

alter table comments enable row level security;
create policy comments_read on comments for select using (app.can_view(resource_id));
create policy comments_insert on comments for insert with check (created_by = app.uid() and app.can_comment(resource_id));
create policy comments_update on comments for update using (created_by = app.uid() or app.can_manage(resource_id) or app.can_edit(resource_id));

alter table resource_groups enable row level security;
create policy rg_read on resource_groups for select using (app.can_view(resource_id));
create policy rg_write on resource_groups for all using (app.can_share(resource_id)) with check (app.can_share(resource_id));

alter table resource_grants enable row level security;
create policy grants_read on resource_grants for select using (user_id = app.uid() or app.can_view(resource_id));
create policy grants_write on resource_grants for all using (app.can_share(resource_id)) with check (app.can_share(resource_id));

alter table project_members enable row level security;
create policy pm_read on project_members for select using (app.can_view(project_id));
create policy pm_write on project_members for all using (app.can_manage(project_id)) with check (app.can_manage(project_id));

alter table resource_links enable row level security;
create policy links_read on resource_links for select using (app.can_view(from_id) and app.can_view(to_id));
create policy links_write on resource_links for all using (app.can_edit(from_id)) with check (app.can_edit(from_id) and app.can_view(to_id));

alter table resource_dependencies enable row level security;
create policy deps_read on resource_dependencies for select using (app.can_view(from_id) and app.can_view(to_id));
create policy deps_write on resource_dependencies for all using (app.can_edit(from_id)) with check (app.can_edit(from_id) and app.can_view(to_id));

alter table bookmarks enable row level security;
create policy bookmarks_own on bookmarks for all using (user_id = app.uid() and app.can_view(resource_id)) with check (user_id = app.uid() and app.can_view(resource_id));
alter table recent_views enable row level security;
create policy recent_own on recent_views for all using (user_id = app.uid() and app.can_view(resource_id)) with check (user_id = app.uid() and app.can_view(resource_id));
alter table subscriptions enable row level security;
create policy subs_own on subscriptions for all using (user_id = app.uid()) with check (user_id = app.uid() and (resource_id is null or app.can_view(resource_id)));

-- Messaging
alter table channel_members enable row level security;
create policy cm_read on channel_members for select using (app.can_view(channel_id));
create policy cm_own on channel_members for insert with check (user_id = app.uid() and app.can_view(channel_id));
create policy cm_own_upd on channel_members for update using (user_id = app.uid());

alter table messages enable row level security;
create policy messages_read on messages for select using (app.can_view(channel_id));
create policy messages_insert on messages for insert with check (author_id = app.uid() and app.can_comment(channel_id));
create policy messages_update on messages for update using (author_id = app.uid() or app.can_edit(channel_id));

alter table message_reactions enable row level security;
create policy reactions_read on message_reactions for select using (exists (select 1 from messages m where m.id = message_id and app.can_view(m.channel_id)));
create policy reactions_write on message_reactions for all using (user_id = app.uid()) with check (user_id = app.uid() and exists (select 1 from messages m where m.id = message_id and app.can_view(m.channel_id)));

alter table message_drafts enable row level security;
create policy drafts_own on message_drafts for all using (user_id = app.uid()) with check (user_id = app.uid() and app.can_view(channel_id));

alter table polls enable row level security;
create policy polls_read on polls for select using (exists (select 1 from messages m where m.id = message_id and app.can_view(m.channel_id)));
create policy polls_insert on polls for insert with check (exists (select 1 from messages m where m.id = message_id and m.author_id = app.uid()));
alter table poll_votes enable row level security;
create policy votes_read on poll_votes for select using (exists (select 1 from polls p join messages m on m.id = p.message_id where p.id = poll_id and app.can_view(m.channel_id)));
create policy votes_write on poll_votes for all using (user_id = app.uid()) with check (user_id = app.uid() and exists (select 1 from polls p join messages m on m.id = p.message_id where p.id = poll_id and app.can_comment(m.channel_id) and (p.closes_at is null or p.closes_at > now())));

alter table mentions enable row level security;
create policy mentions_read on mentions for select using (mentioned_user_id = app.uid() or mentioned_by = app.uid());
create policy mentions_insert on mentions for insert with check (mentioned_by = app.uid());
create policy mentions_update on mentions for update using (mentioned_user_id = app.uid());

alter table announcement_acks enable row level security;
create policy acks_read on announcement_acks for select using (user_id = app.uid() or app.can_manage(announcement_id));
create policy acks_insert on announcement_acks for insert with check (user_id = app.uid() and app.can_view(announcement_id));

-- Work plan child tables
alter table deliverable_contributors enable row level security;
create policy dc_read on deliverable_contributors for select using (app.can_view(deliverable_id));
create policy dc_write on deliverable_contributors for all using (app.can_edit(deliverable_id)) with check (app.can_edit(deliverable_id));

alter table task_assignees enable row level security;
create policy ta_read on task_assignees for select using (app.can_view(task_id));
create policy ta_write on task_assignees for all using (app.can_edit(task_id)) with check (app.can_edit(task_id));

alter table task_dependencies enable row level security;
create policy td_read on task_dependencies for select using (app.can_view(task_id));
create policy td_write on task_dependencies for all using (app.can_edit(task_id)) with check (app.can_edit(task_id) and app.can_view(depends_on_id));

alter table grant_periods enable row level security;
create policy gp_read on grant_periods for select using (app.is_member());
revoke insert, update, delete on grant_periods from systohm_app;

alter table meeting_participants enable row level security;
create policy mp_read on meeting_participants for select using (app.can_view(meeting_id));
create policy mp_write on meeting_participants for all using (app.can_edit(meeting_id) or user_id = app.uid()) with check (app.can_edit(meeting_id) or (user_id = app.uid() and app.can_view(meeting_id)));

alter table meeting_agenda_items enable row level security;
create policy mai_read on meeting_agenda_items for select using (app.can_view(meeting_id));
create policy mai_write on meeting_agenda_items for all using (app.can_edit(meeting_id)) with check (app.can_edit(meeting_id));

alter table meeting_time_options enable row level security;
create policy mto_read on meeting_time_options for select using (app.can_view(meeting_id));
create policy mto_write on meeting_time_options for all using (app.can_edit(meeting_id)) with check (app.can_edit(meeting_id));

alter table meeting_time_votes enable row level security;
create policy mtv_read on meeting_time_votes for select using (exists (select 1 from meeting_time_options o where o.id = option_id and app.can_view(o.meeting_id)));
create policy mtv_write on meeting_time_votes for all using (user_id = app.uid()) with check (user_id = app.uid() and exists (select 1 from meeting_time_options o where o.id = option_id and app.can_view(o.meeting_id)));

alter table decision_votes enable row level security;
create policy dv_read on decision_votes for select using (app.can_view(decision_id));
create policy dv_write on decision_votes for all using (user_id = app.uid()) with check (user_id = app.uid() and app.can_comment(decision_id)
  and exists (select 1 from decisions d where d.resource_id = decision_id and d.decision_status = 'voting'));

alter table collab_request_targets enable row level security;
create policy crt_read on collab_request_targets for select using (app.can_view(request_id));
create policy crt_write on collab_request_targets for all using (app.can_edit(request_id)) with check (app.can_edit(request_id));

alter table collab_request_people enable row level security;
create policy crp_read on collab_request_people for select using (app.can_view(request_id));
create policy crp_write on collab_request_people for all using (app.can_edit(request_id)) with check (app.can_edit(request_id));

alter table templates enable row level security;
create policy templates_read on templates for select using (app.is_member());
create policy templates_write on templates for all using (app.has_perm('templates.manage') or created_by = app.uid()) with check (app.is_member() and created_by = app.uid());

alter table contribution_credits enable row level security;
create policy credits_read on contribution_credits for select using (user_id = app.uid() or app.can_view(resource_id));
create policy credits_write on contribution_credits for all using (app.can_manage(resource_id)) with check (app.can_manage(resource_id));

alter table notifications enable row level security;
create policy notifications_own on notifications for select using (user_id = app.uid());
create policy notifications_upd on notifications for update using (user_id = app.uid()) with check (user_id = app.uid());
revoke insert on notifications from systohm_app;

alter table activity_events enable row level security;
create policy activity_read on activity_events for select using (
  case when resource_id is not null then app.can_view(resource_id)
       when group_id is not null then app.is_group_member(group_id) or app.coord_level_u(app.uid(), group_id, false) > 0 or app.has_perm('oversight.view_operational')
       else app.is_member() end);
revoke insert, update, delete on activity_events from systohm_app;

alter table audit_log enable row level security;
create policy audit_read on audit_log for select using (
  app.has_perm('security.audit_view')
  or (not security and resource_id is not null and app.can_manage(resource_id))
  or (not security and group_id is not null and app.is_group_leader(group_id)));

alter table data_requests enable row level security;
create policy dr_own on data_requests for select using (user_id = app.uid() or app.has_perm('users.manage'));
create policy dr_insert on data_requests for insert with check (user_id = app.uid());
