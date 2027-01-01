-- Synthetic capacity and constraints on the definitive tables.
begin;
set local search_path = showcase_private, pg_catalog;
do $$
declare
  c record; s text; n integer; seq integer:=0; asin_value text; i bigint; b bigint; e bigint; o bigint;
  fixture_actor uuid:=gen_random_uuid(); family uuid; stamp timestamptz:=now();
  breach boolean; before_count integer;
  first_family uuid; published_ids bigint[]:='{}'; candidate_count int;
begin
  insert into auth.users(id,email) values(fixture_actor,'capacity-'||fixture_actor||'@example.invalid');
  insert into showcase_members(user_id,role,enabled) values(fixture_actor,'admin',true);
  for c in select id,root_slot from showcase_categories where parent_id is null order by root_slot loop
    foreach s in array array['published','reserve','opportunity'] loop
      for n in 1..5 loop
        seq:=seq+1;
        asin_value:='B0CAP'||lpad(seq::text,5,'0');
        family:=gen_random_uuid();
        if seq=1 then first_family:=family; end if;
        insert into public.products(asin,amazon_domain,title) values(asin_value,8,'Synthetic capacity row');
        insert into showcase_brands(code,name,normalized_name) values('cap-'||seq,'Capacity '||seq,'capacity '||seq) returning id into b;
        insert into showcase_identities(asin,family_key,family_status,redirect_status,brand_id,category_id,identity_payload,
          source_provider,acquisition_key,source_observed_at)
          values(asin_value,family,'verified','clear',b,c.id,'{}','keepa','cap-'||seq,stamp) returning id into i;
        -- Trusted fixture rows isolate the placement constraints; proof replay is covered by database_smoke.sql.
        insert into showcase_evaluations(identity_id,commercial_rev,acquisition_key,provider,license_version,category_id,brand_id,
          origin,evaluation_key,observed_at,acquired_at,knowledge_cutoff_at,evaluated_at,valid_until,price_cents,shipping_cents,
          total_cents,avg90_cents,previous_min_cents,minimum_avg90_cents,result,record_class,valid90_seconds,algorithm_version,rules_version,config_version,manifest)
        values(i,1,'cap-'||seq,'keepa','fixture',c.id,b,'fixture','cap-'||seq,stamp,stamp,stamp,stamp,stamp+interval '1 minute',
          30000,0,30000,40000,40000,30000,'eligible','180',7776000,'fixture','fixture',1,'{}') returning id into e;
        insert into showcase_offers(identity_id,opening_evaluation_id,latest_evaluation_id,started_at,last_checked_at,status)
          values(i,e,e,stamp-interval '1 day',stamp,'open') returning id into o;
        insert into showcase_positions(offer_id,identity_id,root_category_id,root_slot,brand_id,family_key,section,slot,
          editorial_deadline,approval_evaluation_id,approved_commercial_rev,approved_by,publication_price_cents)
          values(o,i,c.id,c.root_slot,b,family,s,n,9999999999,e,1,fixture_actor,30000) returning id into i;
        if s='published' then published_ids:=array_append(published_ids,i); end if;
      end loop;
    end loop;
  end loop;
  set constraints all immediate;
  select count(*) into before_count from showcase_positions;
  if before_count<>105 then raise exception 'Expected all 105 legal slots'; end if;
  breach:=false;
  begin
    update showcase_positions set family_key=first_family where id=published_ids[6];
  exception when unique_violation then breach:=true; end;
  if not breach then raise exception 'Duplicate family across categories accepted'; end if;
  breach:=false;
  begin
    update showcase_positions set slot=6 where id=published_ids[1];
  exception when check_violation then breach:=true; end;
  if not breach then raise exception 'Sixth slot accepted'; end if;
  for n in 1..5 loop
    update showcase_positions set top_rank=n,top_deadline=9999999999 where id=published_ids[n];
  end loop;
  breach:=false;
  begin
    update showcase_positions set top_rank=6,top_deadline=9999999999 where id=published_ids[6];
  exception when check_violation then breach:=true; end;
  if not breach then raise exception 'Sixth Top 5 item accepted'; end if;
  breach:=false;
  begin
    update showcase_categories set published_limit=4 where root_slot=1;
  exception when check_violation then breach:=true; end;
  if not breach then raise exception 'Quota lowered below occupied positions'; end if;
  breach:=false;
  begin
    update showcase_offers set status='closed',closed_at=stamp
      where id=(select offer_id from showcase_positions where id=published_ids[1]);
  exception when check_violation then breach:=true; end;
  if not breach then raise exception 'Closed offer retained its position'; end if;
  for n in 106..151 loop
    asin_value:='B0CAP'||lpad(n::text,5,'0');
    insert into public.products(asin,amazon_domain,title) values(asin_value,8,'Synthetic candidate limit row');
    insert into showcase_identities(asin,family_status,redirect_status,identity_payload,source_provider,acquisition_key,source_observed_at)
      values(asin_value,'uncertain','unknown','{}','keepa','cap-'||n,stamp);
  end loop;
  insert into public.keepa_runtime_state(singleton,observed_at,tokens_left,refill_rate) values(true,clock_timestamp(),125,20);
  insert into showcase_operations(kind,logical_key,operation_type,trigger_type,provider,status,cost_status,attempt_no,dispatch_id,
    identity_id,priority,dispatched_at,budget_day,reserved_tokens,actual_tokens,accounted_tokens,lease_generation)
  select 'attempt','candidate-fixture-'||id,'candidate','manual','keepa','settled','certain',1,gen_random_uuid(),
    id,1,statement_timestamp(),(statement_timestamp() at time zone 'Europe/Rome')::date,1,0,0,1
  from showcase_identities where asin between 'B0CAP00001' and 'B0CAP00150';
  get diagnostics candidate_count=row_count;
  if candidate_count<>150 then raise exception 'Candidate fixture count mismatch'; end if;
  select id into i from showcase_identities where asin='B0CAP00151';
  breach:=false;
  begin
    perform reserve_keepa('candidate-151',1::smallint,1,'candidate',false,1::smallint,1,i,null);
  exception when raise_exception then
    if sqlerrm<>'Limite giornaliero candidati raggiunto' then raise; end if;
    breach:=true;
  end;
  if not breach then raise exception '151st distinct candidate accepted'; end if;
  select id into i from showcase_identities where asin='B0CAP00001';
  perform reserve_keepa('candidate-known',1::smallint,1,'candidate',false,1::smallint,1,i,null);
end
$$;
select 'PASS 105 active slots, cross-category family uniqueness, Top 5, quotas, closed episodes and 150 distinct candidates' as result;
rollback;
