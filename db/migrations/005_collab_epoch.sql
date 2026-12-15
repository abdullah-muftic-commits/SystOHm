-- Incremented when a version is restored: clients holding the previous shared state must reload
-- instead of merging it back into the restored text.
alter table documents add column collab_epoch int not null default 0;
alter table maps add column collab_epoch int not null default 0;
