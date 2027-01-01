begin;
set local role postgres;
grant create on schema showcase_private to showcase_admin_rpc, showcase_worker_rpc, showcase_maintenance_rpc;
set local role showcase_admin_rpc;
create function showcase_private.review_amazon_offer(p_session uuid,p_event text,p_offer bigint,p_rev bigint,p_asin text,
  p_marketplace text,p_total integer,p_available boolean)
returns boolean language plpgsql security definer set search_path = pg_catalog, showcase_private as $$
declare actor uuid; matching boolean; o showcase_private.showcase_offers%rowtype;
  i showcase_private.showcase_identities%rowtype; e showcase_private.showcase_evaluations%rowtype;
begin
  actor:=showcase_private.authorize_admin(p_session);
  perform 1 from showcase_private.showcase_settings where id=1 for update;
  select (reason_code='verified') into matching from showcase_private.showcase_events
    where event_key=p_event and actor_id=actor and event_type='amazon_check' and offer_id=p_offer;
  if found then return matching; end if;
  select i1.* into strict i from showcase_private.showcase_identities i1 join showcase_private.showcase_offers o1
    on o1.identity_id=i1.id where o1.id=p_offer for update of i1;
  select * into strict o from showcase_private.showcase_offers where id=p_offer for update;
  select * into strict e from showcase_private.showcase_evaluations where id=o.latest_evaluation_id;
  if o.rev<>p_rev or o.status='closed' then raise exception 'Verifica Amazon superata'; end if;
  matching:=(p_asin=i.asin and p_marketplace=i.marketplace and p_available and p_total=e.total_cents
    and e.result='eligible' and e.valid_until>statement_timestamp() and i.commercial_rev=e.commercial_rev
    and i.acquisition_key=e.acquisition_key and i.redirect_status in ('clear','editor_verified')) is true;
  if not matching then
    delete from showcase_private.showcase_positions where offer_id=o.id;
    update showcase_private.showcase_offers set status='suspended',rev=rev+1 where id=o.id;
  end if;
  insert into showcase_private.showcase_events(event_key,event_type,actor_type,entity_type,entity_key,actor_id,evaluation_id,offer_id,reason_code)
  values(p_event,'amazon_check','admin','offer',o.id::text,actor,e.id,o.id,case when matching then 'verified' else 'discrepancy' end);
  return matching;
end
$$;
create or replace function showcase_private.place_offer(p_session uuid,p_event text,p_offer bigint,p_offer_rev bigint,p_position_rev bigint,
  p_section text,p_slot smallint,p_override text default null)
returns bigint language plpgsql security definer set search_path = pg_catalog, showcase_private as $$
declare actor uuid; cfg showcase_private.showcase_settings%rowtype; i showcase_private.showcase_identities%rowtype;
  o showcase_private.showcase_offers%rowtype; e showcase_private.showcase_evaluations%rowtype;
  pos showcase_private.showcase_positions%rowtype; stamp bigint; duration integer; result_id bigint;
begin
  actor:=showcase_private.authorize_admin(p_session);
  select * into strict cfg from showcase_private.showcase_settings where id=1 for update;
  select (new_state->>'position_id')::bigint into result_id from showcase_private.showcase_events
    where event_key=p_event and actor_id=actor and event_type='place' and entity_key=p_offer::text;
  if found then return result_id; end if;
  select i1.* into strict i from showcase_private.showcase_identities i1 join showcase_private.showcase_offers x
    on x.identity_id=i1.id where x.id=p_offer for update of i1;
  select * into strict o from showcase_private.showcase_offers where id=p_offer for update;
  select * into strict e from showcase_private.showcase_evaluations where id=o.latest_evaluation_id;
  select * into pos from showcase_private.showcase_positions where offer_id=o.id for update;
  if (o.rev=p_offer_rev and pos.rev is not distinct from p_position_rev) is not true or
    (p_section in ('published','reserve','opportunity') and o.status='open' and e.result='eligible' and e.commercial_rev=i.commercial_rev
     and e.config_version=cfg.config_version and i.family_status='verified'
     and (p_section='opportunity' or i.redirect_status in ('clear','editor_verified'))
     and e.acquisition_key=i.acquisition_key and e.valid_until>statement_timestamp()) is not true then
    raise exception 'Offerta scaduta, non verificata o modificata';
  end if;
  if p_section<>'opportunity' and not exists (
    select from showcase_private.showcase_events a where a.id=(
      select max(id) from showcase_private.showcase_events where evaluation_id=e.id and event_type='amazon_check'
    ) and a.reason_code='verified'
  ) then raise exception 'La verifica Amazon per questa valutazione è necessaria'; end if;
  stamp:=showcase_private.editorial_clock(statement_timestamp(),cfg.vacation_started_at,cfg.paused_total_sec);
  duration:=case p_section when 'published' then cfg.published_sec when 'reserve' then cfg.reserve_sec else cfg.opportunity_sec end;
  insert into showcase_private.showcase_positions(offer_id,identity_id,root_category_id,root_slot,brand_id,family_key,section,slot,
     editorial_deadline,grace_deadline,approval_evaluation_id,approved_commercial_rev,approved_by,publication_price_cents,override_reason)
  select o.id,i.id,i.category_id,c.root_slot,i.brand_id,i.family_key,p_section,p_slot,stamp+duration,
     case when p_section<>'opportunity' then stamp+duration+cfg.grace_sec end,
     case when p_section<>'opportunity' then e.id end,case when p_section<>'opportunity' then i.commercial_rev end,
     case when p_section<>'opportunity' then actor end,case when p_section='published' then e.total_cents end,p_override
  from showcase_private.showcase_categories c where c.id=i.category_id
  on conflict (offer_id) do update set section=excluded.section,slot=excluded.slot,
     editorial_deadline=excluded.editorial_deadline,grace_deadline=excluded.grace_deadline,
     approval_evaluation_id=excluded.approval_evaluation_id,approved_commercial_rev=excluded.approved_commercial_rev,
     approved_by=excluded.approved_by,publication_price_cents=excluded.publication_price_cents,
     override_reason=excluded.override_reason,rev=showcase_private.showcase_positions.rev+1,
     top_rank=case when excluded.section='published' then showcase_private.showcase_positions.top_rank end,
     top_deadline=case when excluded.section='published' then showcase_private.showcase_positions.top_deadline end
  returning id into result_id;
  insert into showcase_private.showcase_events(event_key,event_type,actor_type,entity_type,entity_key,actor_id,evaluation_id,offer_id,new_state)
    values(p_event,'place','admin','offer',o.id::text,actor,e.id,o.id,jsonb_build_object('position_id',result_id,'section',p_section));
  return result_id;
end
$$;
set local role showcase_worker_rpc;
create or replace function showcase_private.apply_evaluation(p_event text,p_evaluation bigint,p_expected_offer_rev bigint)
returns bigint language plpgsql security definer set search_path = pg_catalog, showcase_private as $$
declare cfg showcase_private.showcase_settings%rowtype; i showcase_private.showcase_identities%rowtype;
  e showcase_private.showcase_evaluations%rowtype; previous showcase_private.showcase_evaluations%rowtype;
  o showcase_private.showcase_offers%rowtype; destination bigint; new_status text; stamp bigint; episode timestamptz;
begin
  select * into strict cfg from showcase_private.showcase_settings where id=1 for update;
  select offer_id into destination from showcase_private.showcase_events where event_key=p_event and evaluation_id=p_evaluation and event_type in ('evaluate','freshness');
  if found then return destination; end if;
  select * into strict e from showcase_private.showcase_evaluations where id=p_evaluation;
  select * into strict i from showcase_private.showcase_identities where id=e.identity_id for update;
  select * into o from showcase_private.showcase_offers where identity_id=i.id and closed_at is null for update;
  if (e.commercial_rev=i.commercial_rev and e.acquisition_key=i.acquisition_key and e.config_version=cfg.config_version
      and o.rev is not distinct from p_expected_offer_rev) is not true then raise exception 'Risposta superata'; end if;
  if o.id is not null then
    select * into strict previous from showcase_private.showcase_evaluations where id=o.latest_evaluation_id;
    if e.observed_at<=previous.observed_at then raise exception 'Osservazione tardiva'; end if;
  end if;
  episode:=(e.manifest->>'episode_start')::timestamptz;
  new_status:=case when e.result='unavailable' or (previous.total_cents is not null and e.total_cents>previous.total_cents) then 'closed'
     when (e.result='eligible' and e.valid_until>statement_timestamp() and i.redirect_status<>'redirect'
       and (o.id is null or episode=o.started_at)) is true then 'open' else 'suspended' end;
  if o.id is null and new_status='open' then
    insert into showcase_private.showcase_offers(identity_id,opening_evaluation_id,latest_evaluation_id,started_at,last_checked_at,status)
      values(i.id,e.id,e.id,episode,e.observed_at,'open') returning id into destination;
  elsif o.id is not null then
    destination:=o.id;
    if new_status<>'open' then delete from showcase_private.showcase_positions where offer_id=o.id; end if;
    update showcase_private.showcase_offers set latest_evaluation_id=e.id,last_checked_at=e.observed_at,status=new_status,rev=rev+1,
      closed_at=case when new_status='closed' then e.observed_at end,
      close_reason=case when new_status='closed' then 'buy_box_changed' end where id=o.id;
    if new_status='open' then
      stamp:=showcase_private.editorial_clock(statement_timestamp(),cfg.vacation_started_at,cfg.paused_total_sec);
      update showcase_private.showcase_positions set top_rank=null,top_deadline=null,rev=rev+1
        where offer_id=o.id and top_rank is not null and e.record_class='90';
      update showcase_private.showcase_positions set renewal_price_cents=e.total_cents,renewed_at=statement_timestamp(),
        editorial_deadline=stamp+cfg.published_sec,grace_deadline=stamp+cfg.published_sec+cfg.grace_sec,rev=rev+1
        where offer_id=o.id and section='published'
        and stamp<coalesce(grace_deadline,editorial_deadline)
        and e.total_cents::bigint*100<=coalesce(renewal_price_cents,publication_price_cents)::bigint*97;
    end if;
  end if;
  insert into showcase_private.showcase_events(event_key,event_type,actor_type,entity_type,entity_key,evaluation_id,offer_id,new_state)
    values(p_event,case when new_status='open' and o.status='open' and
      (previous.total_cents,previous.record_class) is not distinct from (e.total_cents,e.record_class)
      then 'freshness' else 'evaluate' end,'worker','identity',i.id::text,e.id,destination,jsonb_build_object('status',new_status));
  return destination;
end
$$;
set local role showcase_maintenance_rpc;
create or replace function showcase_private.purge_expired() returns jsonb language plpgsql security definer
set search_path = pg_catalog, showcase_private as $$
declare cutoff timestamptz:=statement_timestamp(); e_count bigint; c_count bigint;
begin
  -- Same ordering as editor; budget code does not acquire the editorial lock after the ledger lock.
  perform 1 from showcase_private.showcase_settings where id=1 for update;
  perform pg_advisory_xact_lock(1739328502,1);
  delete from showcase_private.showcase_admin_sessions where coalesce(revoked_at,expires_at)<cutoff-interval '7 days';
  delete from showcase_private.showcase_notifications where resolved_at<cutoff-interval '90 days';
  delete from showcase_private.showcase_events where occurred_at<cutoff-case
    when event_type in ('technical_log','freshness') then interval '30 days'
    when event_type='technical_anomaly' then interval '90 days' else interval '36 months' end;
  delete from showcase_private.showcase_exclusions where ended_at<cutoff-interval '36 months';
  delete from showcase_private.showcase_offers o where o.closed_at<cutoff-interval '30 days'
    and not exists(select from showcase_private.showcase_positions where offer_id=o.id)
    and not exists(select from showcase_private.showcase_events where offer_id=o.id)
    and not exists(select from showcase_private.showcase_exclusions where offer_id=o.id);
  delete from showcase_private.showcase_evaluations e where e.evaluated_at<cutoff-case
    when e.result='eligible' then interval '30 days' else interval '7 days' end
    and not exists(select from showcase_private.showcase_offers where e.id in (opening_evaluation_id,latest_evaluation_id))
    and not exists(select from showcase_private.showcase_positions where approval_evaluation_id=e.id)
    and not exists(select from showcase_private.showcase_events where evaluation_id=e.id);
  get diagnostics e_count=row_count;
  delete from showcase_private.showcase_evidence_chunks c
    where c.created_at<cutoff-interval '7 days' and not exists(select from showcase_private.showcase_evaluation_evidence where chunk_id=c.id);
  get diagnostics c_count=row_count;
  -- Compact charges per actual dispatch day; keep an independent replay barrier.
  with removed as (
    delete from showcase_private.showcase_operations o
    where kind='attempt' and status in ('settled','released') and cost_status<>'assumed'
      and completed_at<cutoff-case when error_code is null then interval '30 days' else interval '90 days' end
      and not exists(select from showcase_private.showcase_operations active
        where active.provider=o.provider and active.logical_key=o.logical_key and active.kind='attempt'
          and active.status in ('reserved','sending','uncertain'))
    returning *
  ), tombstones as (
    insert into showcase_private.showcase_operations(kind,logical_key,operation_type,trigger_type,provider,status,cost_status,
      priority,lease_generation,rollup_counts,completed_at)
    select 'rollup',logical_key,'anti_replay','automatic',provider,'released','none',
      0,max(lease_generation),'{}'::jsonb,max(completed_at)
    from removed group by provider,logical_key
    on conflict(provider,kind,logical_key) where kind<>'attempt' do update set
      completed_at=greatest(showcase_private.showcase_operations.completed_at,excluded.completed_at)
  )
  insert into showcase_private.showcase_operations(kind,logical_key,operation_type,trigger_type,provider,status,cost_status,
    category_id,priority,budget_day,accounted_tokens,lease_generation,rollup_counts,completed_at)
  select 'rollup','daily:'||budget_day||':'||operation_type||':'||coalesce(category_id::text,'-'),
    operation_type,'automatic',provider,'settled','certain',category_id,0,budget_day,sum(accounted_tokens),
    max(lease_generation),jsonb_build_object('attempts',count(*)),max(completed_at)
  from removed where accounted_tokens is not null group by provider,budget_day,operation_type,category_id
  on conflict(provider,kind,logical_key) where kind<>'attempt' do update set
    accounted_tokens=showcase_private.showcase_operations.accounted_tokens+excluded.accounted_tokens,
    rollup_counts=jsonb_build_object('attempts',(showcase_private.showcase_operations.rollup_counts->>'attempts')::bigint+
      (excluded.rollup_counts->>'attempts')::bigint),
    completed_at=greatest(showcase_private.showcase_operations.completed_at,excluded.completed_at);
  delete from showcase_private.showcase_operations where kind='rollup' and completed_at<cutoff-interval '24 months';
  return jsonb_build_object('evaluations',e_count,'chunks',c_count);
end
$$;
set local role postgres;
grant execute on function showcase_private.review_amazon_offer(uuid,text,bigint,bigint,text,text,integer,boolean) to showcase_admin;
revoke create on schema showcase_private from showcase_admin_rpc, showcase_worker_rpc, showcase_maintenance_rpc;
commit;
