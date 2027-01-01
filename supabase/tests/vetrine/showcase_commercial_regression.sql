-- Synthetic regression suite. Execute only after the incremental Test bridge; roll back all fixture writes.
begin;
set local search_path=showcase_private,pg_catalog;

create function pg_temp.bis_evaluation(p_identity bigint,p_acquisition text,p_observed timestamptz,
  p_valid_until timestamptz,p_price integer,p_result text,p_episode timestamptz)
returns bigint language sql as $$
  insert into showcase_evaluations(identity_id,commercial_rev,acquisition_key,provider,license_version,evaluation_key,
    origin,observed_at,acquired_at,knowledge_cutoff_at,evaluated_at,valid_until,price_cents,shipping_cents,total_cents,
    avg90_cents,previous_min_cents,minimum_avg90_cents,result,record_class,valid90_seconds,algorithm_version,rules_version,config_version,manifest)
  select i.id,i.commercial_rev,p_acquisition,'keepa','synthetic-v1',p_acquisition,'fixture',
    p_observed,p_observed,p_observed,p_observed,p_valid_until,p_price,
    case when p_price is not null then 100 end,p_price+100,40500,40000,30000,p_result,
    case when p_result='eligible' then 'absolute' end,7689600,'fixture','fixture',cfg.config_version,
    jsonb_build_object('episode_start',p_episode)
  from showcase_identities i cross join showcase_settings cfg where i.id=p_identity and cfg.id=1
  returning id
$$;

do $test$
declare
  uid uuid:=gen_random_uuid(); auth_id uuid:=gen_random_uuid(); second_auth uuid:=gen_random_uuid();
  sid uuid; second_sid uuid; category bigint; brand bigint; n integer; identity_id bigint; evaluation_id bigint; offer_id bigint;
  identities bigint[]:='{}'; evaluations bigint[]:='{}'; offers bigint[]:='{}'; asins text[]:='{}';
  prefix text:='3c-bis-'||gen_random_uuid();
  ts timestamptz:=statement_timestamp()-interval '5 minutes';
  episode timestamptz:=ts-interval '2 hours'; expiry timestamptz:=ts+interval '90 minutes';
  first_position bigint; second_position bigint; original_deadline bigint; reserve_position bigint; next_eval bigint;
  client_a text:=repeat('1',64); client_b text:=repeat('2',64); account_a text:=repeat('a',64);
  account_b text:=repeat('b',64); observed timestamptz:=ts+interval '1 minute';
begin
  if simulation_target() is distinct from 'lwaehxhjrdvpqousunnf' or exists (
    select from showcase_settings where worker_state<>'off' or publication_state<>'off'
  ) then raise exception 'AFFARIO-TEST con interruttori spenti richiesto'; end if;

  -- Exercise the production SELECT in this transaction without turning on the public switch.
  execute replace(replace(replace(
    pg_get_functiondef('showcase_private.read_showcase()'::regprocedure),
    'showcase_private.read_showcase()', 'pg_temp.bis_public_preview()'),
    'SECURITY DEFINER','SECURITY INVOKER'), ' and s.publication_state=''on''', '');

  insert into auth.users(id,email) values(uid,'showcase-bis-'||uid||'@example.invalid');
  insert into auth.sessions(id,user_id) values(auth_id,uid),(second_auth,uid);
  insert into showcase_members(user_id,role,enabled) values(uid,'admin',true);
  sid:=open_admin_session(uid,auth_id,'aal2',ts);
  second_sid:=open_admin_session(uid,second_auth,'aal2',ts);
  select id into strict category from showcase_categories where code='smartphone';
  insert into showcase_brands(code,name,normalized_name) values(prefix,'Synthetic 3C-bis',prefix) returning id into brand;
  for n in 1..5 loop
    asins:=array_append(asins,'Z8BIS'||lpad(n::text,5,'0'));
    insert into public.products(asin,amazon_domain,title) values(asins[n],8,'Synthetic 3C-bis');
    insert into showcase_identities(asin,category_id,brand_id,family_key,family_status,redirect_status,identity_payload,
      source_provider,acquisition_key,source_observed_at)
      values(asins[n],category,brand,gen_random_uuid(),'verified','clear','{"title":"Synthetic 3C-bis","memory":"128 GB"}',
        'keepa',prefix||'-origin-'||n,ts) returning id into identity_id;
    evaluation_id:=pg_temp.bis_evaluation(identity_id,prefix||'-origin-'||n,ts,expiry,29900,'eligible',episode);
    insert into showcase_offers(identity_id,opening_evaluation_id,latest_evaluation_id,started_at,last_checked_at,status)
      values(identity_id,evaluation_id,evaluation_id,episode,ts,'open') returning id into offer_id;
    identities:=array_append(identities,identity_id); evaluations:=array_append(evaluations,evaluation_id);
    offers:=array_append(offers,offer_id);
  end loop;

  begin
    perform place_offer(sid,prefix||'-unchecked',offers[1],1,null,'published',1::smallint);
    raise exception 'Unchecked offer assigned' using errcode='XX000';
  exception when raise_exception then
    if sqlerrm not like 'La verifica Amazon%' then raise; end if;
  end;
  if commercial_verification_deadline(offers[1],evaluations[1]) is not null then raise exception 'Missing review accepted'; end if;

  for n in 1..3 loop
    if review_amazon_offer(sid,prefix||'-review-'||n,offers[n],1,asins[n],'amazon-it',30000,true) is not true then
      raise exception 'Matching manual attestation rejected';
    end if;
  end loop;
  first_position:=place_offer(sid,prefix||'-pub1',offers[1],1,null,'published',1::smallint);
  second_position:=place_offer(sid,prefix||'-pub2',offers[2],1,null,'published',2::smallint);
  reserve_position:=place_offer(sid,prefix||'-reserve',offers[3],1,null,'reserve',1::smallint);
  perform set_top(sid,prefix||'-top1',first_position,1,1::smallint);
  perform set_top(sid,prefix||'-top2',second_position,1,2::smallint);
  insert into showcase_positions(offer_id,identity_id,root_category_id,root_slot,brand_id,family_key,section,slot,
    editorial_deadline,approval_evaluation_id,approved_commercial_rev,approved_by,publication_price_cents)
  select offers[4],i.id,category,c.root_slot,brand,i.family_key,'published',3,
    extract(epoch from statement_timestamp())::bigint+3600,evaluations[4],1,uid,30000
  from showcase_identities i join showcase_categories c on i.category_id=c.id where i.id=identities[4];
  if not exists(select from pg_temp.bis_public_preview() where asin=asins[1] and top_rank=1) or
    exists(select from pg_temp.bis_public_preview() where asin=asins[4]) then
    raise exception 'Projection did not accept the verified publication and filter the stale slot';
  end if;
  delete from showcase_positions p where p.offer_id=offers[4];
  select top_deadline into original_deadline from showcase_positions where id=first_position;
  perform swap_top(sid,prefix||'-swap',first_position,2,second_position,2);
  if not exists(select from showcase_positions where id=first_position and top_rank=2 and top_deadline=original_deadline) or
     not exists(select from showcase_positions where id=second_position and top_rank=1) then raise exception 'Top ranks not swapped'; end if;

  -- Identical prices and commercial identity retain only the original manual deadline.
  update showcase_identities set acquisition_key=prefix||'-same',source_observed_at=observed where id=identities[1];
  next_eval:=pg_temp.bis_evaluation(identities[1],prefix||'-same',observed,expiry+interval '1 minute',29900,'eligible',episode);
  perform apply_evaluation(prefix||'-apply-same',next_eval,1);
  if commercial_verification_deadline(offers[1],next_eval) is distinct from expiry or
    not exists(select from showcase_positions where id=first_position and top_rank=2) then
    raise exception 'Equivalent evaluation failed or extended original deadline';
  end if;

  -- Same offer with a different lower price loses the publication and Top 5 in the same transaction.
  update showcase_identities set acquisition_key=prefix||'-cheaper',source_observed_at=observed+interval '1 minute' where id=identities[1];
  next_eval:=pg_temp.bis_evaluation(identities[1],prefix||'-cheaper',observed+interval '1 minute',
    expiry+interval '2 minutes',28900,'eligible',episode);
  perform apply_evaluation(prefix||'-apply-cheaper',next_eval,2);
  if commercial_verification_deadline(offers[1],next_eval) is not null or
     exists(select from showcase_positions where id=first_position) or
     exists(select from pg_temp.bis_public_preview() where asin=asins[1]) or
     not exists(select from showcase_offers where id=offers[1] and status='suspended') then
    raise exception 'Price change left a publication or Top rank';
  end if;

  update showcase_identities set acquisition_key=prefix||'-no-buy-box',source_observed_at=observed where id=identities[2];
  next_eval:=pg_temp.bis_evaluation(identities[2],prefix||'-no-buy-box',observed,null,null,'unavailable',episode);
  perform apply_evaluation(prefix||'-apply-no-buy-box',next_eval,1);
  if exists(select from showcase_positions where id=second_position) then raise exception 'Unavailable Buy Box stayed in Top'; end if;

  -- The changed reserve retains its editorial slot but cannot replace a published offer.
  update showcase_identities set acquisition_key=prefix||'-reserve-new',source_observed_at=observed where id=identities[3];
  next_eval:=pg_temp.bis_evaluation(identities[3],prefix||'-reserve-new',observed,expiry,28900,'eligible',episode);
  perform apply_evaluation(prefix||'-apply-reserve',next_eval,1);
  insert into showcase_events(event_key,event_type,actor_type,entity_type,entity_key,category_id,previous_state)
    values(prefix||'-vacancy','withdraw','worker','position',first_position::text,category,'{"section":"published","slot":1}');
  if commercial_verification_deadline(offers[3],next_eval) is not null or
    promote_simulated_reserve(jsonb_build_object('id',reserve_position,'identityId',identities[3],'offerId',offers[3],'positionRev',1,'offerRev',2),
      jsonb_build_object('id',first_position,'slot',1,'categoryId',category),prefix||'-failed-promotion') or
    not exists(select from showcase_positions where id=reserve_position and section='reserve') then
    raise exception 'Unverified reserve promoted';
  end if;

  if review_amazon_offer(sid,prefix||'-wrong-asin',offers[4],1,asins[5],'amazon-it',30000,true) then
    raise exception 'Wrong ASIN attested';
  end if;
  update showcase_identities set redirect_status='redirect' where id=identities[5];
  if review_amazon_offer(sid,prefix||'-redirect',offers[5],1,asins[5],'amazon-it',30000,true) then
    raise exception 'Redirect attested';
  end if;

  -- An earlier positive proof cannot be reused after its explicitly stored expiry.
  insert into showcase_events(event_key,event_type,actor_type,entity_type,entity_key,evaluation_id,offer_id,reason_code,new_state)
    select prefix||'-old-proof','amazon_check','admin','offer',o.id::text,e.id,o.id,'verified',
      jsonb_build_object('commercial_facts',commercial_facts(i,e),'verified_until',ts)
    from showcase_offers o join showcase_identities i on o.identity_id=i.id
      join showcase_evaluations e on o.latest_evaluation_id=e.id where o.id=offers[3];
  if commercial_verification_deadline(offers[3],next_eval) is not null or exists(select from read_showcase())
    or pg_get_functiondef('showcase_private.read_showcase()'::regprocedure) not like '%commercial.deadline is not null%' then
    raise exception 'Expired verification or missing public guard';
  end if;

  if not admit_admin_auth('signin',client_a,account_a) then raise exception 'First login blocked'; end if;
  update showcase_auth_limits set attempts=8,retry_at=statement_timestamp()-interval '1 hour',
    window_end=statement_timestamp()+interval '1 minute' where operation='signin' and subject_type='account' and subject_key=account_a;
  if admit_admin_auth('signin',client_b,account_a) or not admit_admin_auth('signin',client_a,account_b) then
    raise exception 'Account limit leaked across subjects or clients';
  end if;
  update showcase_auth_limits set attempts=24,window_end=statement_timestamp()+interval '1 minute'
    where operation='signin' and subject_type='client' and subject_key=client_a;
  if admit_admin_auth('signin',client_a,account_b) or not admit_admin_auth('signin',client_b,account_b) then
    raise exception 'Client limit leaked across clients or accounts';
  end if;
  if not admit_admin_auth('totp',client_a,account_a) then raise exception 'Login exhausted the TOTP bucket'; end if;

  -- Each partial success independently prevents further admin access.
  if revoke_admin_session(sid,second_auth) or not revoke_admin_session(sid,auth_id)
    or not revoke_admin_session(sid,auth_id) or not auth_session_exists(auth_id,uid) then
    raise exception 'Application revocation failed, not bound or not idempotent';
  end if;
  begin
    perform authorize_admin(sid);
    raise exception 'Revoked session accepted' using errcode='XX000';
  exception when insufficient_privilege then null;
  end;
  delete from auth.sessions where id=second_auth;
  begin
    perform authorize_admin(second_sid);
    raise exception 'Auth-revoked session accepted' using errcode='XX000';
  exception when insufficient_privilege then null;
  end;
  set constraints all immediate;
end
$test$;
rollback;
select 'PASS commercial equivalence, expiry, price, unavailable, redirect, ASIN, reserve, Top 5, public guard, auth buckets and revocation' as result;
