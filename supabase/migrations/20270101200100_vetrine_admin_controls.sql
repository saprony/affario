begin;
set local role postgres;
set local role showcase_owner;
create table showcase_private.showcase_auth_limits (
  operation text not null check (operation in ('signin','totp','refresh')),
  subject_type text not null check (subject_type in ('client','account')),
  subject_key text not null check (subject_key ~ '^[0-9a-f]{64}$'),
  window_end timestamptz not null,
  retry_at timestamptz not null,
  attempts integer not null check (attempts between 0 and 24),
  primary key(operation,subject_type,subject_key)
);
create index showcase_auth_limits_expiry_idx on showcase_private.showcase_auth_limits(window_end);
alter table showcase_private.showcase_auth_limits enable row level security;
create policy showcase_auth_limits_rpc on showcase_private.showcase_auth_limits
  to showcase_admin_rpc using (true) with check (true);
grant select,insert,update,delete on showcase_private.showcase_auth_limits to showcase_admin_rpc;
set local role postgres;
grant create on schema showcase_private to showcase_admin_rpc;
set local role showcase_admin_rpc;

create function showcase_private.admit_admin_auth(p_operation text,p_client text,p_account text)
returns boolean language plpgsql security definer set search_path=pg_catalog,showcase_private as $$
declare at_time timestamptz:=clock_timestamp(); window_end_at timestamptz; subject text;
  subject_type_name text; ceiling integer; used integer;
begin
  if p_operation is null or p_operation not in ('signin','totp','refresh')
    or (p_client ~ '^[0-9a-f]{64}$' and p_account ~ '^[0-9a-f]{64}$') is not true then
    raise exception 'Richiesta di accesso non valida';
  end if;
  window_end_at:=date_trunc('minute',at_time)+interval '1 minute';
  delete from showcase_private.showcase_auth_limits where window_end<at_time-interval '15 minutes';

  -- All transactions acquire the client bucket before the account bucket.
  foreach subject_type_name in array array['client','account'] loop
    subject:=case when subject_type_name='client' then p_client else p_account end;
    ceiling:=case when subject_type_name='client' then 24 when p_operation='totp' then 6 else 8 end;
    insert into showcase_private.showcase_auth_limits as limits(operation,subject_type,subject_key,window_end,retry_at,attempts)
      values(p_operation,subject_type_name,subject,window_end_at,at_time,1)
    on conflict(operation,subject_type,subject_key) do update set
      window_end=excluded.window_end,
      attempts=case when limits.window_end<=at_time then 1 else limits.attempts+1 end,
      retry_at=at_time+make_interval(secs=>case when limits.window_end<=at_time or limits.attempts<2
        then 0 else least(16,power(2,limits.attempts-2)) end)
    where limits.window_end<=at_time or (limits.attempts<ceiling and limits.retry_at<=at_time)
    returning attempts into used;
    if not found then return false; end if;
  end loop;
  return true;
end
$$;

-- The server supplies both IDs from its signed HttpOnly cookie. This also works after JWT expiry.
create function showcase_private.revoke_admin_session(p_session uuid,p_auth_session uuid)
returns boolean language plpgsql security definer set search_path=pg_catalog,showcase_private as $$
begin
  update showcase_private.showcase_admin_sessions set revoked_at=coalesce(revoked_at,statement_timestamp())
    where id=p_session and kind='session' and auth_session_id=p_auth_session;
  if not found then return false; end if;
  update showcase_private.showcase_admin_sessions set revoked_at=statement_timestamp()
    where parent_session_id=p_session and revoked_at is null;
  return true;
end
$$;

create function showcase_private.admin_auth_session_active(p_user uuid,p_auth_session uuid)
returns boolean language sql stable security definer set search_path=pg_catalog,showcase_private as $$
  select showcase_private.auth_session_exists(p_auth_session,p_user)
$$;

create function showcase_private.swap_top(p_session uuid,p_event text,p_first bigint,p_first_rev bigint,
  p_second bigint,p_second_rev bigint)
returns void language plpgsql security definer set search_path=pg_catalog,showcase_private as $$
declare actor uuid; first_position showcase_private.showcase_positions%rowtype;
  second_position showcase_private.showcase_positions%rowtype; stamp bigint;
begin
  actor:=showcase_private.authorize_admin(p_session);
  select showcase_private.editorial_clock(statement_timestamp(),vacation_started_at,paused_total_sec)
    into strict stamp from showcase_private.showcase_settings where id=1 for update;
  select * into strict first_position from showcase_private.showcase_positions where id=p_first and rev=p_first_rev;
  select * into strict second_position from showcase_private.showcase_positions where id=p_second and rev=p_second_rev;
  if p_first=p_second or exists (
    select from showcase_private.showcase_positions p join showcase_private.showcase_offers o on o.id=p.offer_id
      join showcase_private.showcase_evaluations e on e.id=o.latest_evaluation_id
    where p.id in (p_first,p_second) and (
      p.section='published' and o.status='open' and p.top_rank is not null and p.top_deadline>stamp and
      coalesce(p.grace_deadline,p.editorial_deadline)>stamp and e.record_class in ('absolute','365','180') and
      showcase_private.commercial_verification_deadline(o.id,e.id) is not null
    ) is not true
  ) then raise exception 'Posizioni Top 5 non riordinabili'; end if;

  update showcase_private.showcase_positions set top_rank=null,top_deadline=null where id in (p_first,p_second);
  update showcase_private.showcase_positions set
    top_rank=case when id=p_first then second_position.top_rank else first_position.top_rank end,
    top_deadline=case when id=p_first then first_position.top_deadline else second_position.top_deadline end,
    rev=rev+1 where id in (p_first,p_second);
  insert into showcase_private.showcase_events(event_key,event_type,actor_type,entity_type,entity_key,actor_id,new_state)
    values(p_event,'top_reorder','admin','position',p_first::text,actor,
      jsonb_build_object('rank',second_position.top_rank,'other_position',p_second,'other_rank',first_position.top_rank));
end
$$;

set local role postgres;
grant execute on function showcase_private.admit_admin_auth(text,text,text),
  showcase_private.revoke_admin_session(uuid,uuid),showcase_private.admin_auth_session_active(uuid,uuid),
  showcase_private.swap_top(uuid,text,bigint,bigint,bigint,bigint)
  to showcase_admin;
revoke create on schema showcase_private from showcase_admin_rpc;
grant create on schema showcase_private to showcase_worker_rpc;
set local role showcase_worker_rpc;

create function showcase_private.keepa_budget_ceiling() returns integer
language sql stable security definer set search_path=pg_catalog,showcase_private as $$
  with local_day as (select (statement_timestamp() at time zone 'Europe/Rome')::date as today)
  select least(5760,floor(extract(epoch from (
      ((today+1)::timestamp at time zone 'Europe/Rome')-(today::timestamp at time zone 'Europe/Rome')
    )) * coalesce((select refill_rate from public.keepa_runtime_state where observed_at is not null and refill_rate>0),20)/300)::integer)
  from local_day
$$;

set local role postgres;
grant execute on function showcase_private.keepa_budget_ceiling() to showcase_admin_rpc;
revoke create on schema showcase_private from showcase_worker_rpc;
commit;
