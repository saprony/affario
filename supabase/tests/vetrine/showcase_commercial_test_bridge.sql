-- Incremental continuation of the private AFFARIO-TEST bridges.
begin;
set local role postgres;
do $guard$
begin
  if showcase_private.simulation_target() is distinct from 'lwaehxhjrdvpqousunnf' then
    raise exception 'AFFARIO-TEST required';
  end if;
end
$guard$;
grant create on schema showcase_private to showcase_admin_rpc,showcase_worker_rpc;
set local role showcase_admin_rpc;

create function showcase_private.admin_dashboard_verified(p_session uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog,showcase_private as $$
declare dashboard jsonb; offers jsonb; categories jsonb;
begin
  dashboard:=showcase_private.admin_dashboard(p_session);
  select coalesce(jsonb_agg(item.value||jsonb_build_object('commercialUntil',proof.deadline,
    'review',case when proof.deadline is not null then 'verified'
      when item.value->>'review'='verified' then 'pending' else item.value->>'review' end)
    order by item.ordinality),'[]'::jsonb) into offers
  from jsonb_array_elements(dashboard->'offers') with ordinality item(value,ordinality)
  join showcase_private.showcase_offers o on o.id=(item.value->>'id')::bigint
  cross join lateral (select showcase_private.commercial_verification_deadline(o.id,o.latest_evaluation_id) as deadline) proof;
  select coalesce(jsonb_agg(item.value||jsonb_build_object('publishedCount',
    (select count(*) from showcase_private.showcase_positions p
     where p.root_category_id=(item.value->>'id')::bigint and p.section='published'))
    order by item.ordinality),'[]'::jsonb) into categories
  from jsonb_array_elements(dashboard->'categories') with ordinality item(value,ordinality);
  return dashboard||jsonb_build_object('offers',offers,'categories',categories,
    'budgetCeiling',showcase_private.keepa_budget_ceiling());
end
$$;

set local role postgres;
grant execute on function showcase_private.admin_dashboard_verified(uuid) to showcase_admin;
revoke create on schema showcase_private from showcase_admin_rpc;
set local role showcase_worker_rpc;

create or replace function showcase_private.recheck_snapshot()
returns setof jsonb language sql stable security definer set search_path=pg_catalog,showcase_private as $$
  select jsonb_build_object(
    'id',p.id::text,'section',p.section,'slot',p.slot,'positionRev',p.rev::text,
    'identityId',i.id::text,'asin',i.asin,'commercialRev',i.commercial_rev::text,'identity',i.identity_payload,
    'offerId',o.id::text,'offerRev',o.rev::text,'categoryId',p.root_category_id::text,'configVersion',s.config_version::text,
    'minimumCents',coalesce(sub.min_avg90_cents,root.min_avg90_cents),'totalCents',e.total_cents,
    'lastCheckedAt',o.last_checked_at,'economicObservedAt',e.observed_at,'validUntil',e.valid_until,
    'commercialUntil',showcase_private.commercial_verification_deadline(o.id,e.id),
    'editorialDeadline',p.editorial_deadline,'graceDeadline',p.grace_deadline,'topDeadline',p.top_deadline,
    'refreshSeconds',s.refresh_sec,'validitySeconds',s.day_validity_sec,
    'vacationStartedAt',s.vacation_started_at,'pausedSeconds',s.paused_total_sec)
  from showcase_private.showcase_positions p
  join showcase_private.showcase_offers o on o.id=p.offer_id
  join showcase_private.showcase_identities i on i.id=p.identity_id
  join showcase_private.showcase_evaluations e on e.id=o.latest_evaluation_id
  join showcase_private.showcase_categories root on root.id=p.root_category_id
  left join showcase_private.showcase_categories sub on sub.id=i.subcategory_id
  cross join showcase_private.showcase_settings s
  where s.id=1 and s.worker_state='off' and s.publication_state='off' and
    p.section in ('published','reserve') and p.approval_evaluation_id is not null and o.status='open'
  order by case when p.section='published' then 0 else 1 end,p.slot,p.root_category_id
$$;

create or replace function showcase_private.apply_simulated_recheck(p_expected jsonb,p_event text,p_decision jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,showcase_private as $$
declare cfg showcase_private.showcase_settings%rowtype; i showcase_private.showcase_identities%rowtype;
  o showcase_private.showcase_offers%rowtype; p showcase_private.showcase_positions%rowtype;
  v showcase_private.showcase_evaluations%rowtype; evaluated bigint; data jsonb; position jsonb;
  reason text:=p_decision->>'reason'; observed timestamptz;
  stamp bigint;
begin
  select * into strict cfg from showcase_private.showcase_settings where id=1 for update;
  if cfg.worker_state<>'off' or cfg.publication_state<>'off' then raise exception 'Simulazione con interruttori spenti'; end if;
  if (statement_timestamp() at time zone 'Europe/Rome')::time<time '06:00' then
    return '{"state":"late"}';
  end if;
  if exists(select from showcase_private.showcase_events where event_key=p_event) then return '{"state":"duplicate"}'; end if;
  select * into i from showcase_private.showcase_identities where id=(p_expected->>'identityId')::bigint for update;
  select * into o from showcase_private.showcase_offers where id=(p_expected->>'offerId')::bigint for update;
  select * into p from showcase_private.showcase_positions where id=(p_expected->>'id')::bigint for update;
  if (i.commercial_rev::text=p_expected->>'commercialRev' and i.asin=p_expected->>'asin'
    and o.rev::text=p_expected->>'offerRev' and p.rev::text=p_expected->>'positionRev'
    and cfg.config_version::text=p_expected->>'configVersion'
    and p.identity_id=i.id and p.offer_id=o.id and o.status='open'
    and p.approval_evaluation_id is not null and p.section=p_expected->>'section'
    and p.section in ('published','reserve')) is not true then return '{"state":"late"}'; end if;
  select * into strict v from showcase_private.showcase_evaluations where id=o.latest_evaluation_id;
  stamp:=showcase_private.editorial_clock(statement_timestamp(),cfg.vacation_started_at,cfg.paused_total_sec);
  if p_decision->>'kind'='withdraw' then
    observed:=(p_decision->>'checkedAt')::timestamptz;
    if observed is not null and (observed<=o.last_checked_at or observed>statement_timestamp()) then return '{"state":"late"}'; end if;
    if reason in ('price_increased','unavailable','redirect','identity_changed','amazon_discrepancy','evidence_insufficient')
      and observed is null then raise exception 'Ricontrollo senza osservazione'; end if;
    if reason='editorial_expired' and stamp<coalesce(p.grace_deadline,p.editorial_deadline)
       or reason='economic_expired' and statement_timestamp()<showcase_private.economic_deadline(v.observed_at,v.valid_until)
       or reason='commercial_expired' and showcase_private.commercial_verification_deadline(o.id,v.id) is not null
       then return '{"state":"late"}'; end if;
    if reason is null or reason not in ('identity_mismatch','redirect','identity_changed','amazon_discrepancy',
      'price_increased','unavailable','evidence_insufficient','editorial_expired','economic_expired','commercial_expired') then raise exception 'Causa non valida'; end if;
    delete from showcase_private.showcase_positions where id=p.id;
    if reason<>'editorial_expired' then
      update showcase_private.showcase_offers set
        status=case when reason in ('price_increased','unavailable') then 'closed' else 'suspended' end,
        closed_at=case when reason in ('price_increased','unavailable') then observed end,
        close_reason=reason,last_checked_at=greatest(last_checked_at,observed),rev=rev+1 where id=o.id;
    end if;
    insert into showcase_private.showcase_events(event_key,event_type,actor_type,entity_type,entity_key,
      evaluation_id,offer_id,category_id,reason_code,previous_state)
      values(p_event,'withdraw','worker','position',p.id::text,v.id,o.id,p.root_category_id,reason,to_jsonb(p));
    return '{"state":"withdrawn"}';
  end if;
  if p_decision->>'kind' is distinct from 'verified' then raise exception 'Ricontrollo non valido'; end if;
  observed:=(p_decision->>'observedAt')::timestamptz;
  if (observed>o.last_checked_at and observed<=statement_timestamp() and
    statement_timestamp()<observed+make_interval(secs=>cfg.day_validity_sec) and
    stamp<coalesce(p.grace_deadline,p.editorial_deadline)) is not true then return '{"state":"late"}'; end if;
  if (p_decision->'data'->>'result'='eligible' and
    (p_decision->'data'->>'total_cents')::integer<=v.total_cents and
    (p_decision->'data'->>'minimum_avg90_cents')::integer=(p_expected->>'minimumCents')::integer) is not true
    then raise exception 'Esito economico incoerente'; end if;
  perform showcase_private.record_identity(i.asin,i.asin,8::smallint,8::smallint,'EUR',
    p_decision->>'acquisitionKey',observed,i.identity_payload,
    case when i.redirect_status='editor_verified' then 'unknown' else 'clear' end);
  data:=p_decision->'data'||jsonb_build_object(
    'identity_id',i.id,'commercial_rev',i.commercial_rev,'acquisition_key',p_decision->>'acquisitionKey',
    'provider','keepa','license_version','synthetic-v1','origin','simulated_recheck',
    'evaluation_key',p_event,'observed_at',observed,'acquired_at',p_decision->>'acquiredAt',
    'knowledge_cutoff_at',p_decision->>'acquiredAt','evaluated_at',statement_timestamp(),
    'valid_until',observed+make_interval(secs=>cfg.day_validity_sec),'config_version',cfg.config_version,
    'rules_version','vetrine-v1','algorithm_version','affario-v1');
  evaluated:=showcase_private.record_evaluation(data,p_decision->'chunks');
  perform showcase_private.apply_evaluation(p_event,evaluated,o.rev);
  select s into position from showcase_private.recheck_snapshot() s where s->>'id'=p.id::text;
  if position is null then return '{"state":"withdrawn"}'; end if;
  return jsonb_build_object('state','verified','position',position);
end
$$;

create or replace function showcase_private.promote_simulated_reserve(p_expected jsonb,p_vacancy jsonb,p_event text)
returns boolean language plpgsql security definer set search_path=pg_catalog,showcase_private as $$
declare cfg showcase_private.showcase_settings%rowtype; i showcase_private.showcase_identities%rowtype;
  o showcase_private.showcase_offers%rowtype; p showcase_private.showcase_positions%rowtype;
  e showcase_private.showcase_evaluations%rowtype; stamp bigint;
begin
  select * into strict cfg from showcase_private.showcase_settings where id=1 for update;
  if cfg.worker_state<>'off' or cfg.publication_state<>'off' or
    (statement_timestamp() at time zone 'Europe/Rome')::time<time '06:00' then return false; end if;
  if exists(select from showcase_private.showcase_events where event_key=p_event) then return false; end if;
  if not exists(
    select from showcase_private.showcase_events where entity_key=p_vacancy->>'id' and entity_type='position'
      and event_type='withdraw' and category_id=(p_vacancy->>'categoryId')::bigint
      and previous_state->>'section'='published' and previous_state->>'slot'=p_vacancy->>'slot'
  ) then return false; end if;
  select * into i from showcase_private.showcase_identities where id=(p_expected->>'identityId')::bigint for update;
  select * into o from showcase_private.showcase_offers where id=(p_expected->>'offerId')::bigint for update;
  select * into p from showcase_private.showcase_positions where id=(p_expected->>'id')::bigint for update;
  select * into e from showcase_private.showcase_evaluations where id=o.latest_evaluation_id;
  stamp:=showcase_private.editorial_clock(statement_timestamp(),cfg.vacation_started_at,cfg.paused_total_sec);
  if (p.identity_id=i.id and p.offer_id=o.id and p.section='reserve' and p.rev::text=p_expected->>'positionRev' and
      p.root_category_id::text=p_vacancy->>'categoryId' and o.rev::text=p_expected->>'offerRev' and o.status='open' and
      coalesce(p.grace_deadline,p.editorial_deadline)>stamp and p.approved_commercial_rev=i.commercial_rev and
      i.redirect_status in ('clear','editor_verified') and e.result='eligible' and e.valid_until>statement_timestamp() and
      e.config_version=cfg.config_version and e.commercial_rev=i.commercial_rev and e.acquisition_key=i.acquisition_key and
      e.origin='simulated_recheck' and e.id<>p.approval_evaluation_id and e.evaluated_at>p.assigned_at) is not true then return false; end if;
  if exists (select from showcase_private.showcase_positions q where q.section='published' and
      (q.family_key=p.family_key or (q.root_category_id=p.root_category_id and q.slot=(p_vacancy->>'slot')::smallint))) or
     (select count(*) from showcase_private.showcase_positions q where q.section='published' and
       q.root_category_id=p.root_category_id and q.brand_id=p.brand_id)>=2 or
     not exists (select from showcase_private.showcase_categories c
       left join showcase_private.showcase_categories sub on sub.id=i.subcategory_id
       join showcase_private.showcase_brands b on b.id=p.brand_id
       where c.id=p.root_category_id and c.enabled and sub.enabled is distinct from false and b.enabled
         and (p_vacancy->>'slot')::smallint<=least(c.published_limit,sub.published_limit)
         and e.avg90_cents>=coalesce(sub.min_avg90_cents,c.min_avg90_cents)
         and (c.root_slot=1 or not coalesce(sub.prefer_diversification,c.prefer_diversification,false)
           or i.subcategory_id is null or nullif(btrim(p.override_reason),'') is not null
           or (select count(*) from showcase_private.showcase_positions x
             join showcase_private.showcase_identities j on j.id=x.identity_id
             where x.section='published' and j.subcategory_id=i.subcategory_id and nullif(btrim(x.override_reason),'') is null)<2)) or
     exists (select from showcase_private.showcase_exclusions x where x.ended_at is null and
       (x.family_key=i.family_key or (x.identity_id=i.id and
         (x.scope='identity' or x.offer_id=o.id or e.total_cents::bigint*100>x.excluded_price_cents::bigint*97))))
     then return false; end if;
  update showcase_private.showcase_positions set section='published',slot=(p_vacancy->>'slot')::smallint,
    editorial_deadline=stamp+cfg.published_sec,grace_deadline=stamp+cfg.published_sec+cfg.grace_sec,
    publication_price_cents=e.total_cents,renewal_price_cents=null,renewed_at=null,rev=rev+1 where id=p.id;
  insert into showcase_private.showcase_events(event_key,event_type,actor_type,entity_type,entity_key,evaluation_id,offer_id,category_id)
    values(p_event,'promote','worker','position',p.id::text,e.id,o.id,p.root_category_id);
  return true;
end
$$;

set local role postgres;
revoke create on schema showcase_private from showcase_worker_rpc;
commit;
