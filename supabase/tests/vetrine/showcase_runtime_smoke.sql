-- AFFARIO-TEST only. All synthetic editorial and ledger changes are rolled back.
begin;
insert into showcase_private.showcase_runtime_boundary(project_ref) values('lwaehxhjrdvpqousunnf');
set local search_path = showcase_private, pg_catalog;
do $$
declare
  t timestamptz:=date_trunc('second',statement_timestamp())-interval '2 seconds';
  base_obs timestamptz:=t-interval '1 minute';
  actor uuid:=gen_random_uuid(); auth_id uuid:=gen_random_uuid(); admin_session uuid; b bigint; cat bigint; i bigint; e bigint; o bigint;
  root_slot_num smallint; n integer; asin_value text; family uuid; stamp bigint;
  published jsonb; reserve jsonb; outcome jsonb; proof jsonb; evaluation jsonb;
  op bigint; dispatch uuid:=gen_random_uuid(); denied boolean; today date;
  discovery bigint; discovery_dispatch uuid:=gen_random_uuid(); interactive uuid:=gen_random_uuid();
  submission jsonb; candidate_offer bigint;
begin
  if showcase_private.runtime_project_ref() is distinct from 'lwaehxhjrdvpqousunnf' then
    raise exception 'AFFARIO-TEST required';
  end if;
  if (statement_timestamp() at time zone 'Europe/Rome')::time<time '06:00' then
    raise exception 'Run the editorial smoke outside the Rome automatic pause';
  end if;
  if exists(select from showcase_settings where worker_state<>'off' or publication_state<>'off') then
    raise exception 'Expected both switches off';
  end if;
  insert into auth.users(id,email) values(actor,'recheck-fixture-'||actor||'@example.invalid');
  insert into auth.sessions(id,user_id) values(auth_id,actor);
  insert into showcase_members(user_id,role,enabled) values(actor,'admin',true);
  admin_session:=open_admin_session(actor,auth_id,'aal2',base_obs);
  insert into showcase_brands(code,name,normalized_name) values ('3b-fixture','Synthetic','synthetic') returning id into b;
  select id,root_slot into strict cat,root_slot_num from showcase_categories where code='smartphone';
  stamp:=extract(epoch from statement_timestamp())::bigint;
  for n in 1..2 loop
    asin_value:='B0RCHK000'||n;
    family:=gen_random_uuid();
    insert into public.products(asin,amazon_domain,title) values(asin_value,8,'Synthetic recheck fixture');
    insert into showcase_identities(asin,category_id,brand_id,family_key,family_status,redirect_status,identity_payload,
      source_provider,acquisition_key,source_observed_at)
      values(asin_value,cat,b,family,'verified','clear','{"title":"Synthetic recheck fixture"}','keepa','3b-before-'||n,base_obs)
      returning id into i;
    insert into showcase_evaluations(identity_id,commercial_rev,acquisition_key,provider,license_version,evaluation_key,origin,
      observed_at,acquired_at,knowledge_cutoff_at,evaluated_at,valid_until,price_cents,shipping_cents,total_cents,avg90_cents,
      previous_min_cents,minimum_avg90_cents,result,record_class,valid90_seconds,algorithm_version,rules_version,config_version,manifest)
    values(i,1,'3b-before-'||n,'keepa','synthetic-v1','3b-before-'||n,'fixture',
      base_obs,base_obs,base_obs,base_obs,base_obs+interval '90 minutes',30000,0,30000,39888,
      40000,30000,'eligible','absolute',7689600,'fixture','fixture',
      (select config_version from showcase_settings where id=1),jsonb_build_object('episode_start',t-interval '24 hours'))
      returning id into e;
    insert into showcase_offers(identity_id,opening_evaluation_id,latest_evaluation_id,started_at,last_checked_at,status)
      values(i,e,e,t-interval '24 hours',base_obs,'open') returning id into o;
    if not review_amazon_offer(admin_session,'3b-amazon-'||n,o,1,asin_value,'amazon-it',30000,true) then
      raise exception 'Synthetic Amazon check rejected';
    end if;
    insert into showcase_positions(offer_id,identity_id,root_category_id,root_slot,brand_id,family_key,section,slot,assigned_at,
      editorial_deadline,approval_evaluation_id,approved_commercial_rev,approved_by,publication_price_cents,top_rank,top_deadline)
    values(o,i,cat,root_slot_num,b,family,case when n=1 then 'published' else 'reserve' end,1,base_obs,
      stamp+18000,e,1,actor,case when n=1 then 30000 end,case when n=1 then 1 end,case when n=1 then stamp+1200 end);
  end loop;
  select s into strict published from runtime_recheck_snapshot(true) s where s->>'section'='published';
  select s into strict reserve from runtime_recheck_snapshot(true) s where s->>'section'='reserve';
  if promote_checked_reserve(reserve,published,'3b-unverified',true) then raise exception 'Unverified reserve promoted'; end if;
  update showcase_positions set rev=rev+1 where id=(published->>'id')::bigint;
  outcome:=apply_recheck(published,'3b-race',jsonb_build_object('kind','withdraw','reason','redirect','checkedAt',t),true);
  if outcome->>'state'<>'late' or not exists(select from showcase_positions where top_rank=1) then
    raise exception 'Old worker response overwrote administrative revision';
  end if;
  select s into strict published from runtime_recheck_snapshot(true) s where s->>'section'='published';
  outcome:=apply_recheck(published,'3b-retire',jsonb_build_object('kind','withdraw','reason','price_increased','checkedAt',t),true);
  if outcome->>'state'<>'withdrawn' or exists(select from showcase_positions where top_rank=1 or section='published')
     or not exists(select from showcase_offers where id=(published->>'offerId')::bigint and status='closed') then
    raise exception 'Withdrawal not atomic with Top 5';
  end if;

  proof:=jsonb_build_array(jsonb_build_object('segment_start',t-interval '9600 hours','segment_end',t,
    'clip_start',t-interval '9600 hours','clip_end',t,'use_code','history','intervals',jsonb_build_array(
      jsonb_build_object('starts_at',t-interval '9600 hours','ends_at',t-interval '48 hours','state','valid','cents',40000),
      jsonb_build_object('starts_at',t-interval '48 hours','ends_at',t-interval '24 hours','state','unavailable','cents',null),
      jsonb_build_object('starts_at',t-interval '24 hours','ends_at',t,'state','valid','cents',30000))));
  evaluation:=jsonb_build_object('price_cents',30000,'shipping_cents',0,'total_cents',30000,'avg90_cents',39888,
    'min90_cents',30000,'minimum_avg90_cents',30000,'previous_min_cents',40000,'result','eligible',
    'record_class','absolute','valid90_seconds',7689600,'manifest',jsonb_build_object(
      'episode_start',t-interval '24 hours','source_start',t-interval '9600 hours','qualified_start',true));
  outcome:=apply_recheck(reserve,'3b-verify-reserve',jsonb_build_object('kind','verified','data',evaluation,
    'chunks',proof,'acquisitionKey','3b-reserve-fresh','observedAt',t,'acquiredAt',t),true);
  if outcome->>'state'<>'verified' then raise exception 'Valid reserve not rechecked: %',outcome; end if;
  if not promote_checked_reserve(outcome->'position',published,'3b-replace',true) then raise exception 'Verified reserve not promoted'; end if;
  if promote_checked_reserve(outcome->'position',published,'3b-replace',true) or exists(select from showcase_positions where top_rank is not null)
     or (select count(*) from showcase_positions where section='published')<>1 then raise exception 'Invalid replacement or Top 5 inheritance'; end if;
  if exists(select from read_showcase()) then raise exception 'Simulated offer escaped disabled projection'; end if;

  insert into showcase_category_brands(category_id,brand_id,priority) values(cat,b,'normal');
  submission:=jsonb_build_object('asin','Z9E1000001','family',gen_random_uuid(),'title','Fixture operativa',
    'category','smartphone','brand','synthetic',
    'identity',jsonb_build_object('title','Fixture operativa','brand','Synthetic','model','Fixture'),
    'data',evaluation||jsonb_build_object('origin','simulated','license_version','synthetic-v1',
      'acquisition_key','runtime-candidate','evaluation_key','runtime-candidate',
      'observed_at',t,'acquired_at',t,'knowledge_cutoff_at',t,'evaluated_at',t,'valid_until',t+interval '90 minutes',
      'algorithm_version','affario-v1','rules_version','vetrine-v1'),
    'chunks',proof);
  if submit_candidate(submission,true)<>'opportunity' or submit_candidate(submission,true)<>'duplicate' then
    raise exception 'Canonical admission or idempotence failed';
  end if;
  select (entry->>'id')::bigint into strict candidate_offer
    from jsonb_array_elements(admin_dashboard_verified(admin_session)->'offers') entry
    where entry->>'asin'='Z9E1000001' and entry->>'section'='opportunity';
  if not review_amazon_offer(admin_session,'runtime-amazon',candidate_offer,1,'Z9E1000001','amazon-it',30000,true) then
    raise exception 'Canonical review rejected';
  end if;
  perform place_offer(admin_session,'runtime-publish',candidate_offer,1,
    (select rev from showcase_positions where offer_id=candidate_offer),'published',2::smallint);
  execute replace(replace(replace(
    pg_get_functiondef('showcase_private.read_showcase()'::regprocedure),
    'showcase_private.read_showcase()', 'pg_temp.runtime_preview()'),
    'SECURITY DEFINER','SECURITY INVOKER'), ' and s.publication_state=''on''', '');
  if not exists(select from pg_temp.runtime_preview() where asin='Z9E1000001'
      and total_cents=30000 and amazon_url='https://www.amazon.it/dp/Z9E1000001?tag=affario-21')
    or exists(select from read_showcase_home()) then raise exception 'Isolated public projection mismatch'; end if;
  set constraints all immediate;

  today:=(statement_timestamp() at time zone 'Europe/Rome')::date;
  insert into public.keepa_runtime_state(singleton,observed_at,tokens_left,refill_rate) values(true,clock_timestamp(),122,20)
    on conflict(singleton) do update set observed_at=excluded.observed_at,tokens_left=excluded.tokens_left,refill_rate=excluded.refill_rate;
  denied:=false;
  begin
    perform reserve_keepa('3b-below-reserve',1::smallint,1,'simulated_recheck',false,1::smallint,3,null,null);
  exception when raise_exception then
    if sqlerrm<>'Budget o riserva Keepa insufficiente' then raise; end if;
    denied:=true;
  end;
  if not denied then raise exception '120 token reserve breached'; end if;
  update public.keepa_runtime_state set tokens_left=125;
  op:=reserve_runtime_recheck('3b-dispatch',1::smallint,3,i,cat,true);
  denied:=false;
  begin
    perform dispatch_keepa(op,1,1,dispatch,true);
  exception when raise_exception then
    if sqlerrm<>'Invio non autorizzato' then raise; end if;
    denied:=true;
  end;
  if not denied or not dispatch_keepa(op,1,1,dispatch,false) then raise exception 'Priority or first dispatch failed'; end if;
  if dispatch_keepa(op,1,1,dispatch,false) then raise exception 'Duplicate dispatch accepted'; end if;
  perform settle_keepa(dispatch,null,true,null);
  if not exists(select from showcase_operations where id=op and status='uncertain' and actual_tokens is null) then
    raise exception 'Ambiguous cost was released';
  end if;
  denied:=false;
  begin
    perform reserve_runtime_recheck('3b-next-hour',1::smallint,3,i,cat,true);
  exception when raise_exception then
    if sqlerrm<>'Ricontrollo precedente non riconciliato' then raise; end if;
    denied:=true;
  end;
  if not denied then raise exception 'New cycle bypassed ambiguous dispatch'; end if;
  perform settle_keepa(dispatch,2,false,'synthetic-3b-reply');
  if not exists(select from showcase_operations where id=op and status='settled' and accounted_tokens=2 and budget_day=today) then
    raise exception 'Late cost reconciliation mismatch';
  end if;
  denied:=false;
  begin
    perform reserve_runtime_discovery('smartphone',true);
  exception when raise_exception then
    if sqlerrm<>'Budget o riserva Keepa insufficiente' then raise; end if;
    denied:=true;
  end;
  if not denied then raise exception 'Discovery breached the reserve'; end if;
  update public.keepa_runtime_state set tokens_left=150;
  discovery:=reserve_runtime_discovery('  Smartphone  ',true);
  if discovery is null or discovery is distinct from reserve_runtime_discovery('smartphone',true) then
    raise exception 'Discovery keys are not normalized and idempotent';
  end if;
  if not begin_runtime_interactive(interactive,true) or not runtime_interactive_pending()
    or dispatch_runtime_keepa(discovery,discovery_dispatch,true) then raise exception 'Discovery ignored interactive lease'; end if;
  perform end_runtime_interactive(interactive);
  if runtime_interactive_pending() or not dispatch_runtime_keepa(discovery,discovery_dispatch,true)
    or dispatch_runtime_keepa(discovery,gen_random_uuid(),true) then raise exception 'Duplicate discovery dispatch'; end if;
  perform settle_keepa(discovery_dispatch,7,false,null);
  if not exists(select from showcase_operations where id=discovery and accounted_tokens=7 and status='settled') then
    raise exception 'Discovery failed to reconcile actual cost';
  end if;
  insert into showcase_operations(kind,logical_key,operation_type,trigger_type,provider,status,cost_status,
    priority,budget_day,accounted_tokens,lease_generation,rollup_counts)
    values('rollup','3b-budget','fixture','manual','keepa','settled','certain',1,today,5760,1,'{}');
  denied:=false;
  begin
    perform reserve_keepa('3b-exhausted',1::smallint,1,'simulated_recheck',false,1::smallint,1,null,null);
  exception when raise_exception then
    if sqlerrm<>'Budget o riserva Keepa insufficiente' then raise; end if;
    denied:=true;
  end;
  if not denied then raise exception 'Daily budget breached'; end if;
end
$$;
select 'PASS canonical runtime: admission and replay, evidence, admin dashboard, review and manual publication, isolated projection, version conflict, withdrawal/Top 5, reserve promotion, priority, uncertain cost and budget' result;
rollback;
