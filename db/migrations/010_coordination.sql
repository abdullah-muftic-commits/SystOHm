-- Communication activity for the coordination centre (section 18).
-- Returns weekly message VOLUMES per group, never content, authors or channel names, and only to
-- holders of 'coordination.dashboard'. Direct messages are excluded entirely. This lets leadership
-- see where communication has gone quiet without being able to read conversations they are not part of.
create or replace function app.group_comm_stats(weeks int default 8)
returns table (group_id uuid, week_start date, messages int, active_people int, last_message_at timestamptz)
language plpgsql stable security definer set search_path = public, app as $$
begin
  if not app.has_perm('coordination.dashboard') then
    raise exception 'The coordination centre is limited to authorised coordinators' using errcode = 'insufficient_privilege';
  end if;
  return query
    with msgs as (
      select coalesce(r.owner_group_id, rg.group_id) as gid, m.created_at, m.author_id
        from messages m
        join channels c on c.resource_id = m.channel_id and c.channel_type not in ('dm','group_dm')
        join resources r on r.id = m.channel_id and r.deleted_at is null and r.visibility <> 'private'
        left join lateral (select x.group_id from resource_groups x where x.resource_id = r.id limit 1) rg on r.owner_group_id is null
       where m.deleted_at is null and m.created_at > now() - make_interval(weeks => greatest(1, least(weeks, 52)))
    ), last as (
      select coalesce(r.owner_group_id, rg.group_id) as gid, max(m.created_at) as at
        from messages m join channels c on c.resource_id = m.channel_id and c.channel_type not in ('dm','group_dm')
        join resources r on r.id = m.channel_id and r.deleted_at is null and r.visibility <> 'private'
        left join lateral (select x.group_id from resource_groups x where x.resource_id = r.id limit 1) rg on r.owner_group_id is null
       where m.deleted_at is null group by 1
    )
    select g.id, date_trunc('week', w)::date, coalesce(count(ms.created_at), 0)::int, coalesce(count(distinct ms.author_id), 0)::int, l.at
      from groups g
      cross join generate_series(date_trunc('week', now()) - make_interval(weeks => greatest(1, least(weeks, 52)) - 1), date_trunc('week', now()), interval '1 week') w
      left join msgs ms on ms.gid = g.id and date_trunc('week', ms.created_at) = w
      left join last l on l.gid = g.id
     where g.archived_at is null
     group by g.id, w, l.at
     order by g.id, w;
end $$;
grant execute on function app.group_comm_stats(int) to systohm_app;
