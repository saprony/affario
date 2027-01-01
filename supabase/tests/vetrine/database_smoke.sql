-- AFFARIO-TEST only. Synthetic rows and settings changes roll back.
begin;
set local search_path = showcase_private, pg_catalog;
do $$
declare
  t timestamptz:=date_trunc('second',transaction_timestamp())-interval '10 seconds';
  uid uuid:=gen_random_uuid(); auth_id uuid:=gen_random_uuid(); session_id uuid;
  b bigint; cat bigint; i bigint; e bigint; o bigint; p bigint; a bigint; a2 bigint;
  proof jsonb; sample jsonb; check_row record; r bigint; dispatch uuid:=gen_random_uuid();
  tested_count int; failure boolean; renewed_evaluation bigint; confirmation uuid;
begin
  select count(*) into tested_count from pg_tables where schemaname='showcase_private'
    and tablename like 'showcase_%' and tablename<>'showcase_auth_limits';
  if tested_count<>16 or to_regclass('showcase_private.showcase_auth_limits') is null then
    raise exception 'Expected 16 editorial tables and the private auth limiter';
  end if;
  if (select count(*) from showcase_categories where root_slot is not null)<>7 then raise exception 'Missing seven roots'; end if;
  if (select (publication_state,worker_state) from showcase_settings where id=1) is distinct from row('off'::text,'off'::text)
    or exists(select from read_showcase()) then raise exception 'Unsafe default activation'; end if;
  if exists(select from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='showcase_private' and c.relkind='r' and not c.relrowsecurity) then raise exception 'RLS missing'; end if;
  if has_schema_privilege('anon','showcase_private','USAGE') or has_schema_privilege('authenticated','showcase_private','USAGE')
     or has_schema_privilege('service_role','showcase_private','USAGE') or
     has_table_privilege('showcase_worker','showcase_evaluations','SELECT,INSERT,UPDATE,DELETE') or
     has_table_privilege('showcase_admin','showcase_positions','SELECT,INSERT,UPDATE,DELETE') or
     has_function_privilege('showcase_reader','showcase_private.record_evaluation(jsonb,jsonb)','EXECUTE') or
     not has_function_privilege('showcase_reader','showcase_private.read_showcase()','EXECUTE') then raise exception 'ACL leakage'; end if;

  insert into auth.users(id,email) values(uid,'vetrine-fixture-'||uid||'@example.invalid');
  insert into auth.sessions(id,user_id) values(auth_id,uid);
  insert into showcase_members(user_id,role,enabled) values(uid,'admin',true);
  session_id:=open_admin_session(uid,auth_id,'aal2',t);
  insert into public.products(asin,amazon_domain,title) values('B0SYNTH001',8,'Fixture only'),('B0SYNTH002',5,'Wrong marketplace');
  insert into showcase_brands(code,name,normalized_name) values ('fixture','Fixture','fixture') returning id into b;
  select id into cat from showcase_categories where root_slot=1;
  failure:=false;
  begin
    perform record_identity('B0SYNTH001','B0SYNTH002',8::smallint,8::smallint,'EUR','bad',t,'{}','clear');
  exception when raise_exception then failure:=true;
  end;
  if not failure then raise exception 'ASIN mismatch accepted'; end if;
  failure:=false;
  begin
    perform record_identity('B0SYNTH002','B0SYNTH002',8::smallint,8::smallint,'EUR','bad',t,'{}','clear');
  exception when foreign_key_violation then failure:=true;
  end;
  if not failure then raise exception 'Catalog domain mismatch accepted'; end if;
  i:=record_identity('B0SYNTH001','B0SYNTH001',8::smallint,8::smallint,'EUR','fixture-1',t,jsonb_build_object('title','Fixture'),'clear');
  r:=classify_identity(session_id,i,1,cat,null,b,gen_random_uuid(),false,null);
  proof:=jsonb_build_array(jsonb_build_object('segment_start',t-interval '9600 hours','segment_end',t,
    'clip_start',t-interval '9600 hours','clip_end',t,'use_code','history','intervals',jsonb_build_array(
      jsonb_build_object('starts_at',t-interval '9600 hours','ends_at',t-interval '48 hours','state','valid','cents',40000),
      jsonb_build_object('starts_at',t-interval '48 hours','ends_at',t-interval '24 hours','state','unavailable','cents',null),
      jsonb_build_object('starts_at',t-interval '24 hours','ends_at',t,'state','valid','cents',30000))));
  sample:=jsonb_build_object('identity_id',i,'commercial_rev',r,'acquisition_key','fixture-1','provider','keepa',
    'license_version','synthetic','origin','fixture','evaluation_key','fixture-eligible','observed_at',t,'acquired_at',t,
    'knowledge_cutoff_at',t,'evaluated_at',t,'valid_until',t+interval '30 minutes','price_cents',30000,
    'shipping_cents',0,'total_cents',30000,'avg90_cents',39888,'min90_cents',30000,'previous_min_cents',40000,
    'minimum_avg90_cents',30000,'result','eligible','record_class','absolute','valid90_seconds',7689600,
    'rules_version','fixture','algorithm_version','fixture','config_version',(select config_version from showcase_settings where id=1),
    'manifest',jsonb_build_object('episode_start',t-interval '24 hours','qualified_start',true,'source_start',t-interval '9600 hours'));
  failure:=false;
  begin
    perform record_evaluation(sample || '{"evaluation_key":"bad-proof","previous_min_cents":41000}',proof);
  exception when raise_exception then failure:=true;
  end;
  if not failure or exists(select from showcase_evaluations where evaluation_key='bad-proof') then raise exception 'Invalid proof committed'; end if;
  e:=record_evaluation(sample,proof);
  select * into check_row from replay_economics(e);
  if (check_row.record_class,check_row.previous_min_cents,check_row.valid90_seconds,check_row.q25_cents) is distinct from
     row('absolute'::text,40000,7689600::bigint,40000) then raise exception 'Replay mismatch: %',check_row; end if;
  o:=apply_evaluation('fixture-open',e,null);
  failure:=false;
  begin
    perform place_offer(session_id,'fixture-publish-unchecked',o,1,null,'published',1::smallint);
  exception when raise_exception then
    if sqlerrm<>'La verifica Amazon per questa valutazione è necessaria' then raise; end if;
    failure:=true;
  end;
  if not failure then raise exception 'Offer published without reviewing Amazon'; end if;
  if not review_amazon_offer(session_id,'fixture-amazon',o,1,'B0SYNTH001','amazon-it',30000,true) then
    raise exception 'Consistent Amazon price not confirmed';
  end if;
  p:=place_offer(session_id,'fixture-publish',o,1,null,'published',1::smallint);
  if p is distinct from place_offer(session_id,'fixture-publish',o,1,null,'published',1::smallint) then raise exception 'Editorial retry mismatch'; end if;
  perform set_top(session_id,'fixture-top',p,1,1::smallint);
  set constraints all immediate;
  set constraints all deferred;
  if commercial_verification_deadline(o,e) is distinct from t+interval '30 minutes'
    or exists(select from read_showcase()) then raise exception 'Commercial deadline or disabled projection mismatch'; end if;
  perform record_identity('B0SYNTH001','B0SYNTH001',8::smallint,8::smallint,'EUR','fixture-2',t+interval '1 second',
    jsonb_build_object('title','Fixture'),'clear');
  proof:=jsonb_set(jsonb_set(proof,'{0,segment_end}',to_jsonb(t+interval '1 second')),
    '{0,clip_end}',to_jsonb(t+interval '1 second'));
  proof:=jsonb_set(proof,'{0,intervals}',(proof->0->'intervals')||jsonb_build_array(
    jsonb_build_object('starts_at',t,'ends_at',t+interval '1 second','state','valid','cents',28000)));
  renewed_evaluation:=record_evaluation(sample||jsonb_build_object('evaluation_key','fixture-renewal','acquisition_key','fixture-2',
    'observed_at',t+interval '1 second','acquired_at',t+interval '1 second','knowledge_cutoff_at',t+interval '1 second',
    'evaluated_at',t+interval '1 second','price_cents',28000,'total_cents',28000,'min90_cents',28000),proof);
  if apply_evaluation('fixture-renew',renewed_evaluation,1)<>o then raise exception 'Renewal replaced episode'; end if;
  if exists(select from showcase_positions where id=p)
    or commercial_verification_deadline(o,renewed_evaluation) is not null then
    raise exception 'Price changed without invalidating the publication and Top 5';
  end if;
  perform exclude_offers(session_id,'identity',i,null,null,'fixture exclude',null);
  if exists(select from read_showcase()) then raise exception 'Exclusion still public'; end if;
  if exists(select from showcase_positions where id=p) then raise exception 'Top 5 or slot retained'; end if;
  failure:=review_amazon_offer(session_id,'fixture-amazon-discrepancy',o,2,'B0SYNTH001','amazon-it',31000,true);
  if failure or (select status from showcase_offers where id=o)<>'suspended' then
    raise exception 'Amazon discrepancy did not suspend the offer';
  end if;
  failure:=false;
  begin
    perform apply_evaluation('fixture-late',e,1);
  exception when raise_exception then failure:=true;
  end;
  if not failure then raise exception 'Late worker applied'; end if;

  insert into public.keepa_runtime_state(singleton,observed_at,tokens_left,refill_rate) values(true,clock_timestamp(),125,20);
  a:=reserve_keepa('fixture-invocation',1::smallint,1,'check',false,2::smallint,5,i,cat);
  a2:=reserve_keepa('fixture-invocation',1::smallint,1,'check',false,2::smallint,5,i,cat);
  if a<>a2 then raise exception 'Reservation not idempotent'; end if;
  failure:=false;
  begin
    perform reserve_keepa('fixture-too-expensive',1::smallint,1,'check',false,2::smallint,1,i,cat);
  exception when raise_exception then failure:=true;
  end;
  if not failure then raise exception '120-token reserve breached'; end if;
  if not dispatch_keepa(a,1,1,dispatch,false) or dispatch_keepa(a,1,1,dispatch,false) then raise exception 'Dispatch not one-shot'; end if;
  perform settle_keepa(dispatch,null,true,null);
  failure:=false;
  begin
    perform reserve_keepa('fixture-invocation',2::smallint,2,'check',false,2::smallint,1,i,cat);
  exception when raise_exception then failure:=true;
  end;
  if not failure then raise exception 'Ambiguous dispatch retried'; end if;
  if not settle_keepa(dispatch,3,false,'synthetic-provider-id') or settle_keepa(dispatch,3,false,'synthetic-provider-id') then
    raise exception 'Settlement not idempotent'; end if;
  if (select sum(accounted_tokens) from showcase_operations where logical_key='fixture-invocation')<>3 then raise exception 'Double charged'; end if;
  confirmation:=request_confirmation(session_id,'category_limits',cat::text,1);
  if change_category_limits(session_id,confirmation,cat,1,4::smallint,5::smallint,5::smallint,30000)<>2 then
    raise exception 'Category configuration did not advance';
  end if;
  if (select published_limit from showcase_categories where id=cat)<>4 then raise exception 'Category quota not saved'; end if;
  if not withdraw_offer(session_id,'fixture-withdraw',o,3,'fixture withdrawal') then raise exception 'Withdrawal failed'; end if;
  if withdraw_offer(session_id,'fixture-withdraw',o,3,'fixture withdrawal') then raise exception 'Withdrawal was replayed'; end if;
  insert into showcase_notifications(deduplication_key,type,severity,first_seen_at,last_seen_at,resolved_at)
    values('old-fixture','fixture','info',now()-interval '95 days',now()-interval '95 days',now()-interval '91 days');
  perform purge_expired();
  if exists(select from showcase_notifications where deduplication_key='old-fixture') or not exists(select from showcase_evaluations where id=e) then
    raise exception 'Retention failed'; end if;
  r:=purge_evidence_source('keepa',i);
  if r<>2 or exists(select from showcase_evidence_chunks where identity_id=i) then raise exception 'Source purge failed'; end if;
  set constraints all immediate;
end
$$;
select 'PASS schema, ACL, ASIN/marketplace, proof/replay, editor and Top 5, budget/idempotence, retention and purge' as result;
rollback;
