begin;
set local search_path = showcase_private, pg_catalog;
grant create on schema showcase_private to showcase_worker_rpc,showcase_admin_rpc,showcase_maintenance_rpc;
grant select(observed_at,tokens_left,refill_rate) on public.keepa_runtime_state to showcase_worker_rpc;
create policy showcase_budget_telemetry on public.keepa_runtime_state for select to showcase_worker_rpc using (true);
grant select,insert,update on showcase_operations,showcase_notifications to showcase_worker_rpc;
grant usage on sequence showcase_operations_id_seq,showcase_notifications_id_seq to showcase_worker_rpc;
create policy worker_operations on showcase_operations to showcase_worker_rpc using (true) with check (true);
create policy worker_notifications on showcase_notifications to showcase_worker_rpc using (true) with check (true);

set local role showcase_worker_rpc;
create function showcase_private.check_keepa_budget(p_tokens integer,p_automatic boolean,p_other_id bigint) returns date
language plpgsql set search_path = pg_catalog, showcase_private as $$
declare at_time timestamptz:=clock_timestamp(); today date; capacity int; balances record; spent bigint; reserved bigint;
begin
  if p_tokens is null or p_tokens<=0 or (p_automatic and p_tokens>20) then raise exception 'Prenotazione non valida'; end if;
  if p_automatic and ((at_time at time zone 'Europe/Rome')::time<time '06:00' or
      not exists(select from showcase_private.showcase_settings where id=1 and worker_state='on')) then
    raise exception 'Worker sospeso';
  end if;
  today:=(at_time at time zone 'Europe/Rome')::date;
  -- DB lock shared across all Vetrine Keepa senders, never held over a network call.
  perform pg_advisory_xact_lock(1739328502, 1);
  select observed_at,tokens_left,refill_rate into balances from public.keepa_runtime_state where observed_at is not null;
  if not found or balances.observed_at<at_time-interval '60 seconds'
     or balances.observed_at>at_time or coalesce(balances.tokens_left,-1)<0
     or coalesce(balances.refill_rate,0)<=0 then raise exception 'Telemetria Keepa insufficiente'; end if;
  capacity:=least(5760,floor(
    extract(epoch from (((today+1)::timestamp at time zone 'Europe/Rome')-(today::timestamp at time zone 'Europe/Rome')))
      * balances.refill_rate/300)::int);
  select coalesce(sum(coalesce(accounted_tokens,0)),0),
    coalesce(sum(reserved_tokens) filter (where status in ('reserved','sending','uncertain')),0)
    into spent,reserved
    from showcase_private.showcase_operations
    where provider='keepa' and id is distinct from p_other_id and (
      (kind='rollup' and budget_day=today) or
      (kind='attempt' and ((status='settled' and budget_day=today)
        or status in ('sending','uncertain') or (status='reserved' and reservation_until>at_time)))
    );
  if spent+reserved+p_tokens>capacity or balances.tokens_left-reserved-p_tokens<120 then
    raise exception 'Budget o riserva Keepa insufficiente';
  end if;
  return today;
end
$$;

create function showcase_private.reserve_keepa(p_key text,p_attempt smallint,p_lease bigint,p_type text,p_automatic boolean,p_priority smallint,
  p_tokens integer,p_identity bigint,p_category bigint)
returns bigint language plpgsql security definer set search_path = pg_catalog, showcase_private as $$
declare found_row showcase_private.showcase_operations%rowtype; day date;
begin
  if p_key is null or p_key='' or p_key like 'daily:%' or p_attempt is null or p_attempt<1 or p_lease is null or p_lease<1
     or p_automatic is null then raise exception 'Identità del tentativo non valida'; end if;
  perform pg_advisory_xact_lock(1739328502,1);
  select * into found_row from showcase_private.showcase_operations where kind='attempt' and provider='keepa'
    and logical_key=p_key and attempt_no=p_attempt;
  if found then
    if (found_row.lease_generation,found_row.reserved_tokens,found_row.identity_id,found_row.category_id,found_row.operation_type,
      found_row.trigger_type) is distinct from (p_lease,p_tokens,p_identity,p_category,p_type,case when p_automatic then 'automatic' else 'manual' end) then
      raise exception 'Chiave di operazione riutilizzata con attributi diversi';
    end if;
    return found_row.id;
  end if;
  if exists(select from showcase_private.showcase_operations where provider='keepa' and logical_key=p_key
    and (kind='rollup' or status in ('sending','uncertain') or cost_status='assumed')) then
    raise exception 'Replay o costo precedente non riconciliato';
  end if;
  update showcase_private.showcase_operations set status='released',cost_status='none',completed_at=clock_timestamp(),rev=rev+1
    where provider='keepa' and logical_key=p_key and status='reserved' and reservation_until<=clock_timestamp();
  day:=showcase_private.check_keepa_budget(p_tokens,p_automatic,null);
  insert into showcase_private.showcase_operations(kind,logical_key,operation_type,trigger_type,provider,status,cost_status,
    attempt_no,identity_id,category_id,priority,scheduled_at,reservation_until,budget_day,reserved_tokens,lease_generation)
  values('attempt',p_key,p_type,case when p_automatic then 'automatic' else 'manual' end,
    'keepa','reserved','reserved',p_attempt,p_identity,p_category,p_priority,now(),clock_timestamp()+interval '60 seconds',day,p_tokens,p_lease)
    returning id into found_row.id;
  return found_row.id;
end
$$;

create function showcase_private.dispatch_keepa(p_id bigint,p_expected_rev bigint,p_lease bigint,p_dispatch uuid,p_interactive_pending boolean)
returns boolean language plpgsql security definer set search_path = pg_catalog, showcase_private as $$
declare a showcase_private.showcase_operations%rowtype; day date; moment timestamptz;
begin
  perform pg_advisory_xact_lock(1739328502,1);
  select * into strict a from showcase_private.showcase_operations where id=p_id and provider='keepa' and kind='attempt' for update;
  if a.dispatch_id=p_dispatch then return false; end if;
  if p_dispatch is null or p_interactive_pending is distinct from false or a.rev<>p_expected_rev or a.lease_generation<>p_lease or
      a.status<>'reserved' or a.reservation_until<=clock_timestamp() then raise exception 'Invio non autorizzato'; end if;
  day:=showcase_private.check_keepa_budget(a.reserved_tokens,a.trigger_type='automatic',a.id);
  moment:=clock_timestamp();
  if day<>(moment at time zone 'Europe/Rome')::date or (a.trigger_type='automatic' and
    (moment at time zone 'Europe/Rome')::time<time '06:00') then raise exception 'Confine di dispatch superato'; end if;
  update showcase_private.showcase_operations set status='sending',cost_status='uncertain',dispatched_at=moment,
    budget_day=day,dispatch_id=p_dispatch,rev=rev+1 where id=a.id;
  return true;
end
$$;

create function showcase_private.settle_keepa(p_dispatch uuid,p_actual integer,p_uncertain boolean,p_request text)
returns boolean language plpgsql security definer set search_path = pg_catalog, showcase_private as $$
declare a showcase_private.showcase_operations%rowtype;
begin
  perform pg_advisory_xact_lock(1739328502,1);
  select * into strict a from showcase_private.showcase_operations where dispatch_id=p_dispatch and provider='keepa' for update;
  if a.cost_status='certain' then
    if (a.actual_tokens,a.provider_request_key) is distinct from (p_actual,p_request) then raise exception 'Riconciliazione discordante'; end if;
    return false;
  end if;
  if p_uncertain then
    if a.status='uncertain' then return false; end if;
    if a.status<>'sending' then raise exception 'Tentativo non riconciliabile'; end if;
    update showcase_private.showcase_operations set status='uncertain',error_code='ambiguous_dispatch',rev=rev+1 where id=a.id;
  else
    if p_actual is null or p_actual<0 or a.status not in ('sending','uncertain','settled') then raise exception 'Costo non valido'; end if;
    update showcase_private.showcase_operations set status='settled',cost_status='certain',actual_tokens=p_actual,
      accounted_tokens=p_actual,provider_request_key=p_request,completed_at=clock_timestamp(),rev=rev+1 where id=a.id;
  end if;
  return true;
end
$$;

create function showcase_private.report_notification(p_key text,p_type text,p_severity text,p_identity bigint,p_offer bigint,p_operation bigint)
returns bigint language sql security definer set search_path = pg_catalog, showcase_private as $$
  insert into showcase_private.showcase_notifications(deduplication_key,type,severity,identity_id,offer_id,operation_id)
  values(p_key,p_type,p_severity,p_identity,p_offer,p_operation)
  on conflict(deduplication_key) where resolved_at is null
  do update set last_seen_at=statement_timestamp(),occurrences=showcase_private.showcase_notifications.occurrences+1,
    rev=showcase_private.showcase_notifications.rev+1 returning id
$$;
set local role postgres;
set local role showcase_admin_rpc;
create function showcase_private.acknowledge_notification(p_session uuid,p_notification bigint,p_rev bigint,p_resolve boolean)
returns void language plpgsql security definer set search_path = pg_catalog, showcase_private as $$
declare actor uuid;
begin
 actor:=showcase_private.authorize_admin(p_session);
 update showcase_private.showcase_notifications set acknowledged_at=coalesce(acknowledged_at,statement_timestamp()),
   acknowledged_by=coalesce(acknowledged_by,actor),resolved_at=case when p_resolve then statement_timestamp() end,
   resolved_by=case when p_resolve then actor end,rev=rev+1 where id=p_notification and rev=p_rev and resolved_at is null;
 if not found then raise exception 'Notifica superata'; end if;
end
$$;
set local role postgres;
grant execute on function showcase_private.reserve_keepa(text,smallint,bigint,text,boolean,smallint,integer,bigint,bigint),
  showcase_private.dispatch_keepa(bigint,bigint,bigint,uuid,boolean),showcase_private.settle_keepa(uuid,integer,boolean,text),
  showcase_private.report_notification(text,text,text,bigint,bigint,bigint) to showcase_worker;
grant execute on function showcase_private.acknowledge_notification(uuid,bigint,bigint,boolean) to showcase_admin;
revoke create on schema showcase_private from showcase_worker_rpc,showcase_admin_rpc,showcase_maintenance_rpc;
commit;
