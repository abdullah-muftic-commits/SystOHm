-- Official deliverables come from the Memorandum of Understanding and may only be marked as such
-- (or have their official code/source changed) by holders of 'deliverables.manage'.
create or replace function app.deliverables_guard() returns trigger language plpgsql as $$
begin
  if current_user <> 'systohm_app' then return new; end if;
  if (tg_op = 'INSERT' and new.is_official)
     or (tg_op = 'UPDATE' and (new.is_official, new.official_source, new.code) is distinct from (old.is_official, old.official_source, old.code) and (new.is_official or old.is_official)) then
    if not app.has_perm('deliverables.manage') then
      raise exception 'Only authorised work-plan managers can record official deliverables' using errcode = 'insufficient_privilege';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists deliverables_guard on deliverables;
create trigger deliverables_guard before insert or update on deliverables for each row execute function app.deliverables_guard();
