begin;
set local role postgres;
grant create on schema showcase_private to showcase_admin_rpc,showcase_worker_rpc;
grant update(published_limit,reserve_limit,opportunity_limit,min_avg90_cents,rev)
  on showcase_private.showcase_categories to showcase_admin_rpc;
set local role showcase_worker_rpc;
-- Take this check under the same advisory lock as reservation and dispatch.
create function showcase_private.check_candidate_limit(p_day date,p_identity bigint)
returns void language plpgsql set search_path = pg_catalog, showcase_private as $$
begin
  if p_identity is null then raise exception 'Il candidato richiede una identità'; end if;
  if exists (
    select from showcase_private.showcase_operations
    where provider='keepa' and kind='attempt' and operation_type='candidate' and budget_day=p_day
      and (dispatched_at is not null or (status='reserved' and reservation_until>clock_timestamp()))
    having count(distinct identity_id)>=150 and not bool_or(identity_id=p_identity)
  ) then raise exception 'Limite giornaliero candidati raggiunto'; end if;
end
$$;
create or replace function showcase_private.reserve_keepa(p_key text,p_attempt smallint,p_lease bigint,p_type text,p_automatic boolean,p_priority smallint,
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
  if p_type='candidate' then perform showcase_private.check_candidate_limit(day,p_identity); end if;
  insert into showcase_private.showcase_operations(kind,logical_key,operation_type,trigger_type,provider,status,cost_status,
    attempt_no,identity_id,category_id,priority,scheduled_at,reservation_until,budget_day,reserved_tokens,lease_generation)
  values('attempt',p_key,p_type,case when p_automatic then 'automatic' else 'manual' end,
    'keepa','reserved','reserved',p_attempt,p_identity,p_category,p_priority,now(),clock_timestamp()+interval '60 seconds',day,p_tokens,p_lease)
    returning id into found_row.id;
  return found_row.id;
end
$$;
create or replace function showcase_private.dispatch_keepa(p_id bigint,p_expected_rev bigint,p_lease bigint,p_dispatch uuid,p_interactive_pending boolean)
returns boolean language plpgsql security definer set search_path = pg_catalog, showcase_private as $$
declare a showcase_private.showcase_operations%rowtype; day date; moment timestamptz;
begin
  perform pg_advisory_xact_lock(1739328502,1);
  select * into strict a from showcase_private.showcase_operations where id=p_id and provider='keepa' and kind='attempt' for update;
  if a.dispatch_id=p_dispatch then return false; end if;
  if p_dispatch is null or p_interactive_pending is distinct from false or a.rev<>p_expected_rev or a.lease_generation<>p_lease or
      a.status<>'reserved' or a.reservation_until<=clock_timestamp() then raise exception 'Invio non autorizzato'; end if;
  day:=showcase_private.check_keepa_budget(a.reserved_tokens,a.trigger_type='automatic',a.id);
  if a.operation_type='candidate' then perform showcase_private.check_candidate_limit(day,a.identity_id); end if;
  moment:=clock_timestamp();
  if day<>(moment at time zone 'Europe/Rome')::date or (a.trigger_type='automatic' and
    (moment at time zone 'Europe/Rome')::time<time '06:00') then raise exception 'Confine di dispatch superato'; end if;
  update showcase_private.showcase_operations set status='sending',cost_status='uncertain',dispatched_at=moment,
    budget_day=day,dispatch_id=p_dispatch,rev=rev+1 where id=a.id;
  return true;
end
$$;
set local role showcase_admin_rpc;
create function showcase_private.change_category_limits(p_session uuid,p_confirmation uuid,p_category bigint,p_rev bigint,
  p_published smallint,p_reserve smallint,p_opportunity smallint,p_min_avg integer)
returns bigint language plpgsql security definer set search_path = pg_catalog, showcase_private as $$
declare actor uuid; c showcase_private.showcase_categories%rowtype;
begin
  actor:=showcase_private.authorize_admin(p_session);
  perform 1 from showcase_private.showcase_settings where id=1 for update;
  select * into strict c from showcase_private.showcase_categories where id=p_category;
  if c.rev<>p_rev then raise exception 'Configurazione superata'; end if;
  perform showcase_private.consume_confirmation(p_session,p_confirmation,'category_limits',p_category::text,p_rev);
  update showcase_private.showcase_categories set published_limit=p_published,
    reserve_limit=p_reserve,opportunity_limit=p_opportunity,min_avg90_cents=p_min_avg,rev=rev+1 where id=p_category;
  update showcase_private.showcase_settings set config_version=config_version+1 where id=1;
  insert into showcase_private.showcase_events(event_key,event_type,actor_type,entity_type,entity_key,actor_id,category_id,previous_state,new_state)
    values(gen_random_uuid()::text,'category_limits','admin','category',p_category::text,actor,p_category,
      jsonb_build_object('published',c.published_limit,'reserve',c.reserve_limit,'opportunity',c.opportunity_limit,'minimum',c.min_avg90_cents),
      jsonb_build_object('published',p_published,'reserve',p_reserve,'opportunity',p_opportunity,'minimum',p_min_avg));
  return p_rev+1;
end
$$;

create function showcase_private.withdraw_offer(p_session uuid,p_event text,p_offer bigint,p_rev bigint,p_reason text)
returns boolean language plpgsql security definer set search_path = pg_catalog, showcase_private as $$
declare actor uuid; o showcase_private.showcase_offers%rowtype;
begin
  actor:=showcase_private.authorize_admin(p_session);
  perform 1 from showcase_private.showcase_settings where id=1 for update;
  if exists(select from showcase_private.showcase_events where event_key=p_event and actor_id=actor
    and event_type='withdraw' and offer_id=p_offer) then return false; end if;
  select * into strict o from showcase_private.showcase_offers where id=p_offer for update;
  if o.rev<>p_rev or o.status='closed' or nullif(btrim(p_reason),'') is null then raise exception 'Ritiro non valido'; end if;
  delete from showcase_private.showcase_positions where offer_id=o.id;
  update showcase_private.showcase_offers set status='closed',closed_at=statement_timestamp(),close_reason=p_reason,
    rev=rev+1 where id=o.id;
  insert into showcase_private.showcase_events(event_key,event_type,actor_type,entity_type,entity_key,actor_id,
    evaluation_id,offer_id,reason_code)
  values(p_event,'withdraw','admin','offer',o.id::text,actor,o.latest_evaluation_id,o.id,p_reason);
  return true;
end
$$;
set local role postgres;
grant execute on function showcase_private.change_category_limits(uuid,uuid,bigint,bigint,smallint,smallint,smallint,integer),
  showcase_private.withdraw_offer(uuid,text,bigint,bigint,text) to showcase_admin;
revoke create on schema showcase_private from showcase_admin_rpc,showcase_worker_rpc;
commit;
