-- 011: Visual page editor and custom databases (section 31).
-- Pages: draft/publish metadata, width, optimistic-concurrency version. Nesting uses resources.parent_id.
alter table pages add column if not exists width text not null default 'normal' check (width in ('narrow','normal','wide'));
alter table pages add column if not exists version int not null default 0;
alter table pages add column if not exists draft_by uuid references users(id);
alter table pages add column if not exists draft_saved_at timestamptz;
alter table pages add column if not exists published_by uuid references users(id);
alter table pages add column if not exists published_at timestamptz;
create index if not exists resources_parent_page on resources(parent_id) where kind = 'page';

-- Databases: optimistic-concurrency version for schema (fields/views) edits.
alter table databases add column if not exists version int not null default 0;
create index if not exists db_records_db on db_records(database_id, position);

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

    -- 2b. Workspace customisation: holders of group.manage_workspace manage the group's pages and databases
    --     (structure and content), separately from ordinary editing rights on research content.
    if r.kind in ('page','database') and r.owner_group_id is not null and r.visibility <> 'private'
       and app.has_group_perm_u(u, r.owner_group_id, 'group.manage_workspace') then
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

-- Who may customise a group's workspace (navigation, page structure): workspace editors and leaders,
-- coordinators with full access to that group, and administrators with groups.manage.
create or replace function app.can_customise_u(u uuid, g uuid) returns boolean
language sql stable security definer set search_path = public, app as $$
  select g is not null and app.user_ok(u) and not app.is_guest_u(u) and (
    app.has_group_perm_u(u, g, 'group.manage_workspace')
    or app.coord_level_u(u, g, false) = 3
    or app.has_perm_u(u, 'groups.manage'))
$$;

-- Workspace navigation (pages shown as WG tabs) is customisation, not ordinary editing:
-- only people who may customise the group can put a top-level page in its navigation or reorder it.
create or replace function app.pages_nav_guard() returns trigger language plpgsql as $$
declare g uuid; parent uuid;
begin
  if current_user <> 'systohm_app' then return new; end if;
  select owner_group_id, parent_id into g, parent from resources where id = new.resource_id;
  if g is null or parent is not null then return new; end if;
  if (tg_op = 'INSERT' and new.show_in_nav)
     or (tg_op = 'UPDATE' and (new.show_in_nav, new.nav_position) is distinct from (old.show_in_nav, old.nav_position)) then
    if not app.can_customise_u(app.uid(), g) then
      raise exception 'Changing the navigation of a workspace requires customisation rights for that group'
        using errcode = 'insufficient_privilege';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists pages_nav_guard on pages;
create trigger pages_nav_guard before insert or update on pages for each row execute function app.pages_nav_guard();

-- Records keep who changed them; the app role cannot forge another author.
create or replace function app.db_records_stamp() returns trigger language plpgsql as $$
begin
  if current_user = 'systohm_app' then
    if tg_op = 'INSERT' then new.created_by := app.uid(); new.created_at := now(); end if;
    if tg_op = 'UPDATE' then new.created_by := old.created_by; new.created_at := old.created_at; end if;
    new.updated_by := app.uid();
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists db_records_stamp on db_records;
create trigger db_records_stamp before insert or update on db_records for each row execute function app.db_records_stamp();
