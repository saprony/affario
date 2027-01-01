-- Bind every publication path to the last manual Amazon attestation and its original deadline.
begin;
set local role postgres;
grant create on schema showcase_private to showcase_admin_rpc,showcase_worker_rpc,showcase_reader_rpc;
grant select(id) on showcase_private.showcase_events to showcase_worker_rpc;
create index showcase_events_commercial_idx on showcase_private.showcase_events(offer_id,id desc)
  where event_type in ('amazon_check','commercial_invalidated');
set local role showcase_admin_rpc;

create function showcase_private.commercial_facts(
  i showcase_private.showcase_identities,e showcase_private.showcase_evaluations
) returns jsonb language sql stable set search_path=pg_catalog,showcase_private as $$
  select jsonb_build_object('asin',i.asin,'marketplace',i.marketplace,'domain',i.amazon_domain,
    'commercial_rev',i.commercial_rev,'variant',i.identity_payload,'redirect',i.redirect_status,
    'price_cents',e.price_cents,'shipping_cents',e.shipping_cents,'total_cents',e.total_cents)
$$;

create function showcase_private.commercial_verification_deadline(p_offer bigint,p_evaluation bigint)
returns timestamptz language sql stable security definer set search_path=pg_catalog,showcase_private as $$
  select (a.new_state->>'verified_until')::timestamptz
  from showcase_private.showcase_offers o
  join showcase_private.showcase_identities i on i.id=o.identity_id
  join showcase_private.showcase_evaluations e on e.id=p_evaluation and e.identity_id=i.id
  cross join lateral (
    select event_type,reason_code,evaluation_id,new_state,occurred_at
    from showcase_private.showcase_events
    where offer_id=o.id and event_type in ('amazon_check','commercial_invalidated')
    order by id desc limit 1
  ) a
  join showcase_private.showcase_evaluations checked on checked.id=a.evaluation_id and checked.identity_id=i.id
  where o.id=p_offer and a.event_type='amazon_check' and a.reason_code='verified'
    and a.occurred_at<=statement_timestamp()
    and (a.new_state->>'verified_until')::timestamptz>statement_timestamp()
    and (a.new_state->>'verified_until')::timestamptz<=checked.valid_until
    and i.marketplace='amazon-it' and i.amazon_domain=8 and i.redirect_status in ('clear','editor_verified')
    and e.result='eligible' and e.price_cents is not null and e.shipping_cents is not null
    and e.total_cents::bigint=e.price_cents::bigint+e.shipping_cents and e.commercial_rev=i.commercial_rev
    and e.acquisition_key=i.acquisition_key and e.observed_at>=checked.observed_at
    and e.evaluated_at<=statement_timestamp()
    and showcase_private.economic_deadline(e.observed_at,e.valid_until)>statement_timestamp()
    and a.new_state->'commercial_facts'=showcase_private.commercial_facts(i,e)
$$;

create or replace function showcase_private.review_amazon_offer(p_session uuid,p_event text,p_offer bigint,p_rev bigint,p_asin text,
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
    and e.identity_id=i.id and e.acquisition_key=i.acquisition_key and i.amazon_domain=8
    and e.price_cents is not null and e.shipping_cents is not null and i.redirect_status in ('clear','editor_verified')) is true;
  if not matching then
    delete from showcase_private.showcase_positions where offer_id=o.id;
    update showcase_private.showcase_offers set status='suspended',rev=rev+1 where id=o.id;
  end if;
  insert into showcase_private.showcase_events(event_key,event_type,actor_type,entity_type,entity_key,actor_id,evaluation_id,offer_id,reason_code,new_state)
  values(p_event,'amazon_check','admin','offer',o.id::text,actor,e.id,o.id,case when matching then 'verified' else 'discrepancy' end,
    case when matching then jsonb_build_object('commercial_facts',showcase_private.commercial_facts(i,e),
      'verified_until',e.valid_until) end);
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
  if p_section<>'opportunity' and showcase_private.commercial_verification_deadline(o.id,e.id) is null then
    raise exception 'La verifica Amazon per questa valutazione è necessaria';
  end if;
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

create or replace function showcase_private.set_top(p_session uuid,p_event text,p_position bigint,p_rev bigint,p_rank smallint)
returns void language plpgsql security definer set search_path = pg_catalog, showcase_private as $$
declare actor uuid; cfg showcase_private.showcase_settings%rowtype;
begin
  actor:=showcase_private.authorize_admin(p_session);
  select * into strict cfg from showcase_private.showcase_settings where id=1 for update;
  if exists(select from showcase_private.showcase_events where event_key=p_event and event_type='top' and actor_id=actor and entity_key=p_position::text) then return; end if;
  update showcase_private.showcase_positions p set top_rank=p_rank,rev=p.rev+1,
    top_deadline=case when p_rank is not null then
      showcase_private.editorial_clock(statement_timestamp(),cfg.vacation_started_at,cfg.paused_total_sec)+cfg.top_sec end
  from showcase_private.showcase_offers o,showcase_private.showcase_evaluations e
  where p.id=p_position and p.rev=p_rev and p.section='published' and o.id=p.offer_id and e.id=o.latest_evaluation_id
    and (p_rank is null or (e.record_class in ('absolute','365','180') and e.valid_until>statement_timestamp()
    and showcase_private.commercial_verification_deadline(o.id,e.id) is not null
    and coalesce(p.grace_deadline,p.editorial_deadline)>showcase_private.editorial_clock(statement_timestamp(),cfg.vacation_started_at,cfg.paused_total_sec)));
  if not found then raise exception 'Posizione non valida per la Top 5'; end if;
  insert into showcase_private.showcase_events(event_key,event_type,actor_type,entity_type,entity_key,actor_id,new_state)
    values(p_event,'top','admin','position',p_position::text,actor,jsonb_build_object('rank',p_rank));
end
$$;

set local role postgres;
grant execute on function showcase_private.commercial_verification_deadline(bigint,bigint)
  to showcase_worker_rpc,showcase_reader_rpc;
revoke create on schema showcase_private from showcase_admin_rpc;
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
  if o.id is not null and (new_status <> 'open' or
      showcase_private.commercial_verification_deadline(o.id,e.id) is null) then
    insert into showcase_private.showcase_events(event_key,event_type,actor_type,entity_type,entity_key,
      evaluation_id,offer_id,reason_code)
    select p_event||':commercial','commercial_invalidated','worker','offer',o.id::text,e.id,o.id,'commercial_recheck'
    from (select event_type from showcase_private.showcase_events where offer_id=o.id
      and event_type in ('amazon_check','commercial_invalidated') order by id desc limit 1) last_review
    where last_review.event_type='amazon_check';
    if new_status='open' and exists (
      select from showcase_private.showcase_positions where offer_id=o.id and section='published'
    ) then new_status:='suspended'; end if;
  end if;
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

create or replace function showcase_private.promote_reserve(p_event text,p_reserve bigint,p_position_rev bigint,p_offer_rev bigint,p_slot smallint)
returns bigint language plpgsql security definer set search_path = pg_catalog, showcase_private as $$
declare cfg showcase_private.showcase_settings%rowtype; p showcase_private.showcase_positions%rowtype;
  o showcase_private.showcase_offers%rowtype; e showcase_private.showcase_evaluations%rowtype;
  i showcase_private.showcase_identities%rowtype; stamp bigint;
begin
  select * into strict cfg from showcase_private.showcase_settings where id=1 for update;
  if cfg.worker_state<>'on' or (statement_timestamp() at time zone 'Europe/Rome')::time<time '06:00' then
    raise exception 'Sostituzioni automatiche sospese';
  end if;
  if exists(select from showcase_private.showcase_events where event_key=p_event and event_type='promote' and entity_key=p_reserve::text) then return p_reserve; end if;
  select * into strict p from showcase_private.showcase_positions where id=p_reserve;
  select * into strict i from showcase_private.showcase_identities where id=p.identity_id for update;
  select * into strict o from showcase_private.showcase_offers where id=p.offer_id for update;
  select * into strict p from showcase_private.showcase_positions where id=p_reserve for update;
  select * into strict e from showcase_private.showcase_evaluations where id=o.latest_evaluation_id;
  stamp:=showcase_private.editorial_clock(statement_timestamp(),cfg.vacation_started_at,cfg.paused_total_sec);
  if (p.section='reserve' and p.rev=p_position_rev and o.rev=p_offer_rev and o.status='open' and
      coalesce(p.grace_deadline,p.editorial_deadline)>stamp and e.result='eligible' and e.valid_until>statement_timestamp()
      and e.acquisition_key=i.acquisition_key and e.commercial_rev=i.commercial_rev and e.config_version=cfg.config_version
      and p.approved_commercial_rev=i.commercial_rev and e.id<>p.approval_evaluation_id
      and showcase_private.commercial_verification_deadline(o.id,e.id) is not null) is not true then
    raise exception 'Riserva da verificare';
  end if;
  update showcase_private.showcase_positions set section='published',slot=p_slot,editorial_deadline=stamp+cfg.published_sec,
    grace_deadline=stamp+cfg.published_sec+cfg.grace_sec,publication_price_cents=e.total_cents,rev=rev+1
    where id=p.id;
  insert into showcase_private.showcase_events(event_key,event_type,actor_type,entity_type,entity_key,evaluation_id,offer_id)
    values(p_event,'promote','worker','position',p.id::text,e.id,o.id);
  return p.id;
end
$$;

set local role showcase_reader_rpc;

create or replace function showcase_private.read_showcase()
returns table(category_code text,category_name text,display_order smallint,slot smallint,top_rank smallint,
  asin text,title text,image_url text,image_note text,amazon_url text,total_cents integer,record_class text,
  visible_until timestamptz,top_visible_until timestamptz,server_at timestamptz)
language sql stable security definer set search_path = pg_catalog, showcase_private as $$
  with live as (
    select s.*,statement_timestamp() at time zone 'Europe/Rome' rome_now,
      showcase_private.editorial_clock(statement_timestamp(),s.vacation_started_at,s.paused_total_sec) editorial_now
    from showcase_private.showcase_settings s where s.id=1 and s.publication_state='on'
  ), eligible as (
    select c.code,c.name,c.display_order,p.slot,p.top_rank,i.asin,
      i.identity_payload->>'title' title,i.identity_payload->>'image_url' image_url,i.identity_payload->>'image_note' image_note,
      e.total_cents,e.record_class,
      least(commercial.deadline,showcase_private.economic_deadline(e.observed_at,e.valid_until),
        case when s.vacation_started_at is null then to_timestamp(coalesce(p.grace_deadline,p.editorial_deadline)+s.paused_total_sec) end) expiration,
      case when p.top_deadline>s.editorial_now then
        case when s.vacation_started_at is null then to_timestamp(p.top_deadline+s.paused_total_sec) else 'infinity'::timestamptz end end top_expiration
    from live s cross join showcase_private.showcase_positions p
    join showcase_private.showcase_offers o on o.id=p.offer_id
    join showcase_private.showcase_evaluations e on e.id=o.latest_evaluation_id
    join showcase_private.showcase_identities i on i.id=p.identity_id
    join showcase_private.showcase_categories c on c.id=p.root_category_id
    join showcase_private.showcase_brands b on b.id=p.brand_id
    cross join lateral (select showcase_private.commercial_verification_deadline(o.id,e.id) as deadline) commercial
    where p.section='published' and o.status='open' and e.result='eligible' and commercial.deadline is not null and
      coalesce(p.grace_deadline,p.editorial_deadline)>s.editorial_now and
      e.commercial_rev=i.commercial_rev and p.approved_commercial_rev=i.commercial_rev and
      e.acquisition_key=i.acquisition_key and i.redirect_status in ('clear','editor_verified') and c.enabled and b.enabled
      and not exists(select from showcase_private.showcase_exclusions x where x.ended_at is null and
        (x.family_key=i.family_key or (x.identity_id=i.id and (x.scope='identity' or
          (x.scope='offer' and (x.offer_id=o.id or e.total_cents::bigint*100>x.excluded_price_cents::bigint*97))))))
  )
  select code,name,display_order,slot,case when top_expiration>statement_timestamp() then top_rank end,asin,title,image_url,image_note,
    'https://www.amazon.it/dp/'||asin||'?tag=affario-21',total_cents,record_class,expiration,
    case when top_expiration is not null then least(expiration,top_expiration) end,statement_timestamp()
  from eligible where expiration>statement_timestamp() order by display_order,slot
$$;

set local role postgres;
revoke create on schema showcase_private from showcase_worker_rpc,showcase_reader_rpc;
commit;
