-- Changing a database's fields is customisation: it needs manage rights (level 4), not just edit rights.
-- The server action checks this too; this trigger makes the rule hold for any query made by the request role.
create or replace function app.databases_schema_guard() returns trigger language plpgsql as $$
begin
  if current_user <> 'systohm_app' then return new; end if;
  if tg_op = 'UPDATE' and new.fields is distinct from old.fields and not app.can_manage(new.resource_id) then
    raise exception 'Changing the fields of a database requires manage rights' using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;
drop trigger if exists databases_schema_guard on databases;
create trigger databases_schema_guard before update on databases for each row execute function app.databases_schema_guard();
