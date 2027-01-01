begin;
set local role postgres;
grant create on schema showcase_private to showcase_reader_rpc;
set local role showcase_reader_rpc;

create function showcase_private.read_showcase_home()
returns table(category_code text, slot smallint, top_rank smallint, asin text, title text,
  image_url text, image_note text, total_cents integer, previous_min_cents integer,
  record_class text, visible_until timestamptz, top_visible_until timestamptz, server_at timestamptz)
language sql stable security definer set search_path = pg_catalog, showcase_private as $$
  select v.category_code,v.slot,v.top_rank,v.asin,v.title,v.image_url,v.image_note,v.total_cents,
    e.previous_min_cents,v.record_class,v.visible_until,v.top_visible_until,v.server_at
  from showcase_private.read_showcase() v
  join showcase_private.showcase_identities i on i.asin=v.asin and i.marketplace='amazon-it'
  join showcase_private.showcase_offers o on o.identity_id=i.id and o.status='open'
  join showcase_private.showcase_evaluations e on e.id=o.latest_evaluation_id
$$;

set local role postgres;
revoke all on function showcase_private.read_showcase_home() from public,anon,authenticated,service_role;
grant execute on function showcase_private.read_showcase_home() to showcase_reader;
revoke create on schema showcase_private from showcase_reader_rpc;
commit;
