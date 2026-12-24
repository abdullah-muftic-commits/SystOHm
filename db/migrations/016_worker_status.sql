-- The worker reports here that it is alive, so Administration can tell "nothing to do" from "not running".
create table worker_status (
  only_row  boolean primary key default true check (only_row),
  seen_at   timestamptz not null
);
alter table worker_status enable row level security; -- no policies: read with the privileged connection only
