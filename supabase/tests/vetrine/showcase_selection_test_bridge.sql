-- Deploy only to AFFARIO-TEST. This bridge accepts synthetic observations.
begin;
set local role postgres;
grant create on schema showcase_private to showcase_worker_rpc;
grant select on showcase_private.showcase_category_brands to showcase_worker_rpc;
drop policy if exists showcase_worker_candidate_rules on showcase_private.showcase_category_brands;
create policy showcase_worker_candidate_rules on showcase_private.showcase_category_brands
  for select to showcase_worker_rpc using (true);
grant insert (asin,amazon_domain,title) on public.products to showcase_worker_rpc;
drop policy if exists showcase_simulated_product_insert on public.products;
create policy showcase_simulated_product_insert on public.products
  for insert to showcase_worker_rpc with check (amazon_domain=8);

set local role showcase_worker_rpc;

create or replace function showcase_private.simulation_target() returns text
language sql stable set search_path=pg_catalog
as $$ select 'lwaehxhjrdvpqousunnf'::text $$;

create or replace function showcase_private.candidate_rules()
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

create or replace function showcase_private.submit_simulated_candidate(p_submission jsonb) returns text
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
  if cfg.worker_state<>'off' or cfg.publication_state<>'off' or
    (data->>'origin'='simulated' and data->>'license_version'='synthetic-v1' and family is not null and
    asin_value ~ '^[A-Z0-9]{10}$' and btrim(p_submission->>'title')<>'' and jsonb_typeof(payload)='object') is not true then
    raise exception 'La RPC accetta solo candidati sintetici con worker e proiezione spenti';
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
    where e1.origin='simulated' and e1.manifest->>'admission_day'=admission_day
    having count(distinct e1.identity_id)>=150 and
      not coalesce(bool_or(e1.identity_id=previous.id),false)
  ) then raise exception 'Limite giornaliero candidati simulati raggiunto'; end if;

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

set local role postgres;
grant execute on function showcase_private.simulation_target(),showcase_private.candidate_rules(),
  showcase_private.submit_simulated_candidate(jsonb) to showcase_worker;
revoke create on schema showcase_private from showcase_worker_rpc;
commit;
