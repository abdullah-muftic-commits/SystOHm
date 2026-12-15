-- Background worker bookkeeping: digest and reminder markers, account anonymisation.
alter table user_preferences add column if not exists last_digest_at timestamptz;
alter table meetings add column if not exists reminder_sent_at timestamptz;
alter table users add column if not exists anonymised_at timestamptz;
create index if not exists notifications_email_idx on notifications(created_at) where emailed_at is null and read_at is null;
create index if not exists resources_deleted_idx on resources(deleted_at) where deleted_at is not null;
