-- Formal outcomes in the decision register are protected in the database, not only in the interface:
--  * Management Committee decisions (type 'mc') can only be recorded as approved/rejected, or
--    re-typed to/from 'mc', by holders of 'decisions.approve_mc' (Chair/Vice-Chair by default).
--    Action-wide Coordinators do not hold it and therefore cannot approve MC decisions.
--  * Other decisions can only be given a final outcome by people who manage the record.
create or replace function app.decisions_guard() returns trigger language plpgsql as $$
declare final text[] := array['approved','rejected','superseded','amended','withdrawn'];
begin
  if current_user <> 'systohm_app' then return new; end if;
  if tg_op = 'UPDATE' and new.decision_type is distinct from old.decision_type
     and (new.decision_type = 'mc' or old.decision_type = 'mc') and not app.has_perm('decisions.approve_mc') then
    raise exception 'Only authorised leadership can change whether a decision is a Management Committee decision' using errcode = 'insufficient_privilege';
  end if;
  if new.decision_status = any(final) and (tg_op = 'INSERT' or new.decision_status is distinct from old.decision_status) then
    if new.decision_type = 'mc' and new.decision_status in ('approved','rejected') and not app.has_perm('decisions.approve_mc') then
      raise exception 'Only authorised leadership can record the outcome of a Management Committee decision' using errcode = 'insufficient_privilege';
    end if;
    if not app.can_manage(new.resource_id) and not (new.decision_type = 'mc' and app.has_perm('decisions.approve_mc')) then
      raise exception 'Recording a final outcome requires manage permission on the decision' using errcode = 'insufficient_privilege';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists decisions_guard on decisions;
create trigger decisions_guard before insert or update on decisions for each row execute function app.decisions_guard();
