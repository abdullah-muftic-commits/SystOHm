-- Private calendar subscription feeds. Only a hash of the feed key is stored; resetting it revokes old links.
alter table user_preferences add column if not exists calendar_feed_hash text;
