-- Canonical worker operations. The isolated trial boundary is provisioned only in AFFARIO-TEST.
begin;
set local role postgres;
set local role showcase_owner;
create table showcase_private.showcase_runtime_boundary (
  singleton boolean primary key default true check(singleton),
  project_ref text not null check(project_ref ~ '^[a-z0-9]{20}$')
);
alter table showcase_private.showcase_runtime_boundary enable row level security;
create policy showcase_runtime_worker_read on showcase_private.showcase_runtime_boundary for select to showcase_worker_rpc using (true);
grant select on showcase_private.showcase_runtime_boundary to showcase_worker_rpc;
set local role postgres;
grant create on schema showcase_private to showcase_worker_rpc;
grant select on showcase_private.showcase_category_brands to showcase_worker_rpc;
create policy showcase_runtime_candidate_rules on showcase_private.showcase_category_brands for select to showcase_worker_rpc using (true);
grant insert (asin,amazon_domain,title) on public.products to showcase_worker_rpc;
create policy showcase_runtime_product_insert on public.products for insert to showcase_worker_rpc with check (amazon_domain=8);
set local role showcase_worker_rpc;

create function showcase_private.runtime_project_ref() returns text
language sql stable security definer set search_path=pg_catalog,showcase_private as $$
  select project_ref from showcase_private.showcase_runtime_boundary where singleton
$$;

create function showcase_private.runtime_worker_allowed(p_trial boolean,p_worker text,p_publication text) returns boolean
language sql stable set search_path=pg_catalog,showcase_private as $$
  select coalesce(case when p_trial is true then p_worker='off' and p_publication='off'
    and showcase_private.runtime_project_ref()='lwaehxhjrdvpqousunnf'
    when p_trial is false then p_worker='on'
    else false end,false)
$$;

create or replace function showcase_private.runtime_candidate_rules()
returns table(category text,subcategory text,brand text,minimum_cents integer)
language sql stable security definer set search_path=pg_catalog,showcase_private as $$
  select distinct root.code, sub.code, alias.name, coalesce(sub.min_avg90_cents,root.min_avg90_cents)
  from showcase_private.showcase_category_brands cb
  join showcase_private.showcase_categories c on c.id=cb.category_id
  join showcase_private.showcase_categories root on root.id=coalesce(c.parent_id,c.id)
  left join showcase_private.showcase_categories sub on sub.id=c.id and c.parent_id is not null
  join showcase_private.showcase_brands b on b.id=cb.brand_id
  cross join lateral unnest(array[b.normalized_name]||b.aliases) alias(name)
  where c.enabled and root.enabled and cb.enabled and b.enabled
    and least(root.opportunity_limit,sub.opportunity_limit)>0
  order by 1,2,3,4
$$;

create or replace function showcase_private.submit_candidate(p_submission jsonb,p_trial boolean) returns text
language plpgsql security definer set search_path=pg_catalog,showcase_private as $$
declare cfg showcase_private.showcase_settings%rowtype;
  root showcase_private.showcase_categories%rowtype; sub showcase_private.showcase_categories%rowtype;
  selected_brand bigint; previous showcase_private.showcase_identities%rowtype;
  selected_identity bigint; evaluation bigint; offer bigint; offer_rev bigint; slot_limit smallint; target_slot smallint;
  stamp bigint; worst_id bigint; worst_slot smallint; worst_rank integer; worst_improvement numeric;
  e showcase_private.showcase_evaluations%rowtype;
  data jsonb:=p_submission->'data'; payload jsonb:=p_submission->'identity';
  family uuid:=(p_submission->>'family')::uuid; asin_value text:=p_submission->>'asin';
  fingerprint text:=encode(sha256(convert_to(p_submission::text,'UTF8')),'hex');
  previous_fingerprint text;
  class_order text[]:=array['absolute','365','180','90'];
  admission_day text;
begin
  select * into strict cfg from showcase_private.showcase_settings where id=1 for update;
  if not showcase_private.runtime_worker_allowed(p_trial,cfg.worker_state,cfg.publication_state) or
    (data->>'origin'=case when p_trial then 'simulated' else 'keepa_candidate' end
      and data->>'license_version'=case when p_trial then 'synthetic-v1' else 'keepa-v1' end and family is not null and
    asin_value ~ '^[A-Z0-9]{10}$' and btrim(p_submission->>'title')<>'' and jsonb_typeof(payload)='object') is not true then
    raise exception 'Candidatura non autorizzata';
  end if;
  select manifest->>'submission_fingerprint' into previous_fingerprint
  from showcase_private.showcase_evaluations where evaluation_key=data->>'evaluation_key';
  if found then
    if previous_fingerprint is distinct from fingerprint then raise exception 'Chiave di candidatura con contenuto diverso'; end if;
    return 'duplicate';
  end if;
  select * into strict root from showcase_private.showcase_categories
    where code=p_submission->>'category' and parent_id is null and enabled;
  if p_submission->>'subcategory' is not null then
    select * into strict sub from showcase_private.showcase_categories
      where code=p_submission->>'subcategory' and parent_id=root.id and enabled;
  end if;
  slot_limit:=least(root.opportunity_limit,sub.opportunity_limit);
  if slot_limit=0 or (data->>'minimum_avg90_cents')::integer is distinct from coalesce(sub.min_avg90_cents,root.min_avg90_cents) then
    raise exception 'Configurazione candidatura superata';
  end if;
  select b.id into strict selected_brand from showcase_private.showcase_category_brands cb
    join showcase_private.showcase_brands b on b.id=cb.brand_id
    where cb.category_id=coalesce(sub.id,root.id) and cb.enabled and b.enabled and
      lower(btrim(p_submission->>'brand'))=any(array[b.normalized_name]||b.aliases)
      and lower(btrim(payload->>'brand'))=any(array[b.normalized_name]||b.aliases);

  select * into previous from showcase_private.showcase_identities
    where marketplace='amazon-it' and asin=asin_value;
  if found then
    if previous.source_observed_at>(data->>'observed_at')::timestamptz or
      (previous.source_observed_at=(data->>'observed_at')::timestamptz and previous.acquisition_key<>data->>'acquisition_key') then
      return 'late';
    end if;
    if (previous.category_id,previous.subcategory_id,previous.brand_id,previous.family_key)
      is distinct from (root.id,sub.id,selected_brand,family) then
      raise exception 'Identità già classificata: serve revisione editoriale';
    end if;
    if previous.redirect_status='redirect' then raise exception 'ASIN in redirect'; end if;
  end if;
  admission_day:=((clock_timestamp() at time zone 'Europe/Rome')::date)::text;
  if exists (
    select from showcase_private.showcase_evaluations e1
    where e1.origin=data->>'origin' and e1.manifest->>'admission_day'=admission_day
    having count(distinct e1.identity_id)>=150 and
      not coalesce(bool_or(e1.identity_id=previous.id),false)
  ) then raise exception 'Limite giornaliero candidati raggiunto'; end if;

  insert into public.products(asin,amazon_domain,title) values(asin_value,8,p_submission->>'title')
    on conflict (asin) do nothing;
  selected_identity:=showcase_private.record_identity(asin_value,asin_value,8::smallint,8::smallint,'EUR',
    data->>'acquisition_key',(data->>'observed_at')::timestamptz,payload,'clear');
  if previous.id is null then
    update showcase_private.showcase_identities i set category_id=root.id,subcategory_id=sub.id,
      brand_id=selected_brand,family_key=family,family_status='verified',
      commercial_rev=i.commercial_rev+1 where i.id=selected_identity;
  end if;
  select data || jsonb_build_object('identity_id',selected_identity,'commercial_rev',i.commercial_rev,'provider','keepa',
    'config_version',cfg.config_version,'manifest',(data->'manifest')||
      jsonb_build_object('submission_fingerprint',fingerprint,'admission_day',admission_day))
    into data from showcase_private.showcase_identities i where i.id=selected_identity;
  evaluation:=showcase_private.record_evaluation(data,p_submission->'chunks');
  select * into strict e from showcase_private.showcase_evaluations where id=evaluation;
  if exists (select from showcase_private.showcase_exclusions x where x.ended_at is null and
    (x.family_key=family or (x.identity_id=selected_identity and
     (x.scope='identity' or (e.total_cents::bigint*100<=x.excluded_price_cents::bigint*97) is not true)))) then
    return 'evaluated';
  end if;
  select o.rev into offer_rev from showcase_private.showcase_offers o
    where o.identity_id=selected_identity and o.closed_at is null;
  offer:=showcase_private.apply_evaluation('candidate:'||e.evaluation_key,evaluation,offer_rev);
  if e.result<>'eligible' or offer is null or not exists (
    select from showcase_private.showcase_offers o where o.id=offer and o.status='open'
  ) then return 'evaluated'; end if;
  if exists(select from showcase_private.showcase_positions p where p.offer_id=offer and p.section='opportunity') then
    return 'opportunity';
  end if;
  if exists(select from showcase_private.showcase_positions p where p.offer_id=offer) then return 'evaluated'; end if;
  stamp:=showcase_private.editorial_clock(clock_timestamp(),cfg.vacation_started_at,cfg.paused_total_sec);
  delete from showcase_private.showcase_positions where section='opportunity' and editorial_deadline<=stamp;
  if exists(select from showcase_private.showcase_positions where family_key=family and section in ('published','reserve','opportunity')) then
    return 'evaluated';
  end if;
  select n::smallint into target_slot from generate_series(1,slot_limit::integer) n
    where not exists(select from showcase_private.showcase_positions p where p.root_category_id=root.id
      and p.section='opportunity' and p.slot=n)
    order by n limit 1;
  if target_slot is null then
    select p.id,p.slot,array_position(class_order,v.record_class),
      v.total_cents::numeric/v.previous_min_cents
    into worst_id,worst_slot,worst_rank,worst_improvement
    from showcase_private.showcase_positions p join showcase_private.showcase_offers o on o.id=p.offer_id
    join showcase_private.showcase_evaluations v on v.id=o.latest_evaluation_id
    where p.root_category_id=root.id and p.section='opportunity'
    order by 3 desc,4 desc,p.assigned_at desc,p.id desc limit 1;
    if worst_id is null or worst_slot>slot_limit or
      (array_position(class_order,e.record_class),e.total_cents::numeric/e.previous_min_cents)
        >= (worst_rank,worst_improvement) then return 'evaluated'; end if;
    delete from showcase_private.showcase_positions where id=worst_id;
    target_slot:=worst_slot;
  end if;
  insert into showcase_private.showcase_positions(offer_id,identity_id,root_category_id,root_slot,brand_id,family_key,
    section,slot,editorial_deadline)
    values(offer,selected_identity,root.id,root.root_slot,selected_brand,family,'opportunity',target_slot,stamp+cfg.opportunity_sec);
  insert into showcase_private.showcase_events(event_key,event_type,actor_type,entity_type,entity_key,evaluation_id,offer_id,new_state)
    values('opportunity:'||e.evaluation_key,'opportunity','worker','offer',offer::text,e.id,offer,
      jsonb_build_object('slot',target_slot,'replaced_position_id',worst_id));
  return 'opportunity';
end
$$;

create or replace function showcase_private.runtime_recheck_snapshot(p_trial boolean)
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
  where s.id=1 and showcase_private.runtime_worker_allowed(p_trial,s.worker_state,s.publication_state) and
    p.section in ('published','reserve') and p.approval_evaluation_id is not null and o.status='open'
  order by case when p.section='published' then 0 else 1 end,p.slot,p.root_category_id
$$;

create or replace function showcase_private.apply_recheck(p_expected jsonb,p_event text,p_decision jsonb,p_trial boolean)
returns jsonb language plpgsql security definer set search_path=pg_catalog,showcase_private as $$
declare cfg showcase_private.showcase_settings%rowtype; i showcase_private.showcase_identities%rowtype;
  o showcase_private.showcase_offers%rowtype; p showcase_private.showcase_positions%rowtype;
  v showcase_private.showcase_evaluations%rowtype; evaluated bigint; data jsonb; position jsonb;
  reason text:=p_decision->>'reason'; observed timestamptz;
  stamp bigint;
begin
  select * into strict cfg from showcase_private.showcase_settings where id=1 for update;
  if not showcase_private.runtime_worker_allowed(p_trial,cfg.worker_state,cfg.publication_state) then raise exception 'Ricontrollo non autorizzato'; end if;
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
    'provider','keepa','license_version',case when p_trial then 'synthetic-v1' else 'keepa-v1' end,
    'origin',case when p_trial then 'simulated_recheck' else 'keepa_recheck' end,
    'evaluation_key',p_event,'observed_at',observed,'acquired_at',p_decision->>'acquiredAt',
    'knowledge_cutoff_at',p_decision->>'acquiredAt','evaluated_at',statement_timestamp(),
    'valid_until',observed+make_interval(secs=>cfg.day_validity_sec),'config_version',cfg.config_version,
    'rules_version','vetrine-v1','algorithm_version','affario-v1');
  evaluated:=showcase_private.record_evaluation(data,p_decision->'chunks');
  perform showcase_private.apply_evaluation(p_event,evaluated,o.rev);
  select s into position from showcase_private.runtime_recheck_snapshot(p_trial) s where s->>'id'=p.id::text;
  if position is null then return '{"state":"withdrawn"}'; end if;
  return jsonb_build_object('state','verified','position',position);
end
$$;

create or replace function showcase_private.promote_checked_reserve(p_expected jsonb,p_vacancy jsonb,p_event text,p_trial boolean)
returns boolean language plpgsql security definer set search_path=pg_catalog,showcase_private as $$
declare cfg showcase_private.showcase_settings%rowtype; i showcase_private.showcase_identities%rowtype;
  o showcase_private.showcase_offers%rowtype; p showcase_private.showcase_positions%rowtype;
  e showcase_private.showcase_evaluations%rowtype; stamp bigint;
begin
  select * into strict cfg from showcase_private.showcase_settings where id=1 for update;
  if not showcase_private.runtime_worker_allowed(p_trial,cfg.worker_state,cfg.publication_state) or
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
      e.origin=case when p_trial then 'simulated_recheck' else 'keepa_recheck' end and e.id<>p.approval_evaluation_id and e.evaluated_at>p.assigned_at) is not true then return false; end if;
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

create function showcase_private.reserve_runtime_recheck(p_key text,p_priority smallint,p_tokens integer,p_identity bigint,p_category bigint,p_trial boolean)
returns bigint language plpgsql security definer set search_path=pg_catalog,showcase_private as $$
declare cfg showcase_private.showcase_settings%rowtype;
begin
  select * into strict cfg from showcase_private.showcase_settings where id=1;
  if not showcase_private.runtime_worker_allowed(p_trial,cfg.worker_state,cfg.publication_state) then return null; end if;
  if (statement_timestamp() at time zone 'Europe/Rome')::time<time '06:00' then return null; end if;
  return showcase_private.reserve_keepa(p_key,1::smallint,1,'recheck',not p_trial,p_priority,p_tokens,p_identity,p_category);
end
$$;

set local role postgres;
grant execute on function showcase_private.runtime_project_ref(),showcase_private.runtime_candidate_rules(),
  showcase_private.submit_candidate(jsonb,boolean),showcase_private.runtime_recheck_snapshot(boolean),
  showcase_private.apply_recheck(jsonb,text,jsonb,boolean),showcase_private.promote_checked_reserve(jsonb,jsonb,text,boolean),
  showcase_private.reserve_runtime_recheck(text,smallint,integer,bigint,bigint,boolean) to showcase_worker;
revoke create on schema showcase_private from showcase_worker_rpc;
commit;
