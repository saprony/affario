-- Apply exclusively to AFFARIO-TEST after checking the project reference.
begin;
set local role postgres;
do $$
begin
  if showcase_private.simulation_target() is distinct from 'lwaehxhjrdvpqousunnf' then
    raise exception 'AFFARIO-TEST required';
  end if;
end
$$;
grant create on schema showcase_private to showcase_admin_rpc;
set local role showcase_admin_rpc;

create or replace function showcase_private.admin_test_target() returns text
language sql stable security definer set search_path=pg_catalog,showcase_private as $$
  select 'lwaehxhjrdvpqousunnf'::text from showcase_private.showcase_settings
    where id=1 and worker_state='off' and publication_state='off'
$$;

create or replace function showcase_private.admin_membership(p_user uuid,p_auth_session uuid)
returns boolean language sql stable security definer set search_path=pg_catalog,showcase_private as $$
  select showcase_private.auth_session_exists(p_auth_session,p_user) and exists (
    select from showcase_private.showcase_members where user_id=p_user and role='admin' and enabled
  )
$$;

create or replace function showcase_private.check_admin_binding(p_session uuid,p_user uuid,p_auth_session uuid,p_mfa timestamptz)
returns void language plpgsql security definer set search_path=pg_catalog,showcase_private as $$
begin
  if showcase_private.authorize_admin(p_session) is distinct from p_user or not exists (
    select from showcase_private.showcase_admin_sessions where id=p_session and auth_session_id=p_auth_session
  ) then raise exception 'Sessione non autorizzata' using errcode='42501'; end if;
  if p_mfa<=statement_timestamp() then
    update showcase_private.showcase_admin_sessions set mfa_verified_at=greatest(mfa_verified_at,p_mfa)
      where id=p_session;
  end if;
end
$$;

create or replace function showcase_private.close_admin_session(p_session uuid)
returns void language sql security definer set search_path=pg_catalog,showcase_private as $$
  update showcase_private.showcase_admin_sessions set revoked_at=statement_timestamp()
    where (id=p_session or parent_session_id=p_session) and revoked_at is null
$$;

create or replace function showcase_private.admin_dashboard(p_session uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,showcase_private as $$
declare cfg showcase_private.showcase_settings%rowtype; stamp bigint;
begin
  perform showcase_private.authorize_admin(p_session);
  select * into strict cfg from showcase_private.showcase_settings where id=1;
  if cfg.publication_state<>'off' or cfg.worker_state<>'off' then
    raise exception 'Il pannello di Test richiede gli interruttori spenti';
  end if;
  stamp:=showcase_private.editorial_clock(statement_timestamp(),cfg.vacation_started_at,cfg.paused_total_sec);
  return jsonb_build_object(
    'categories', (select jsonb_agg(jsonb_build_object('id',id::text,'name',name,'rev',rev::text,
      'published',published_limit,'reserve',reserve_limit,'opportunity',opportunity_limit,'minimum',min_avg90_cents)
      order by display_order) from showcase_private.showcase_categories where root_slot is not null),
    'offers', coalesce((
      select jsonb_agg(row) from (
        select jsonb_build_object(
          'id',o.id::text,'rev',o.rev::text,'identityId',i.id::text,'asin',i.asin,'marketplace',i.marketplace,
          'family',i.family_key,'redirect',i.redirect_status,'identity',i.identity_payload,
          'category',c.name,'categoryId',c.id::text,'positionId',p.id::text,'positionRev',p.rev::text,
          'section',coalesce(p.section,'unassigned'),'slot',p.slot,'top',p.top_rank,
          'status',o.status,'result',e.result,'price',e.total_cents,'prior',e.previous_min_cents,
          'average',e.avg90_cents,'class',e.record_class,'coverage',e.valid90_seconds,
          'anomalies',e.anomalies||e.reason_codes,'shipping',e.shipping_cents,
          'review',coalesce((select a.reason_code from showcase_private.showcase_events a
            where a.event_type='amazon_check' and a.evaluation_id=e.id order by a.id desc limit 1),'pending'),
          'validUntil',e.valid_until,'editorialRemaining',p.editorial_deadline-stamp,
          'graceRemaining',p.grace_deadline-stamp,
          'reserveRechecked',p.section='reserve' and e.id<>p.approval_evaluation_id,
          'topRemaining',p.top_deadline-stamp
        ) row
        from showcase_private.showcase_offers o join showcase_private.showcase_identities i on i.id=o.identity_id
        join showcase_private.showcase_evaluations e on e.id=o.latest_evaluation_id
        left join showcase_private.showcase_categories c on c.id=i.category_id
        left join showcase_private.showcase_positions p on p.offer_id=o.id
        where o.status<>'closed'
        order by c.display_order,p.slot,o.id limit 250
      ) listed
    ),'[]'::jsonb),
    'notifications',coalesce((select jsonb_agg(row) from (
      select jsonb_build_object('id',id::text,'rev',rev::text,'type',type,'severity',severity,
        'occurrences',occurrences,'acknowledged',acknowledged_at is not null) row
      from showcase_private.showcase_notifications where resolved_at is null order by last_seen_at desc limit 50
    ) pending),'[]'::jsonb),
    'exclusions',coalesce((select jsonb_agg(jsonb_build_object('id',x.id::text,'rev',x.rev::text,
      'scope',x.scope,'reason',x.reason_code,'reference',coalesce(i.asin,x.family_key::text)))
      from showcase_private.showcase_exclusions x left join showcase_private.showcase_identities i on i.id=x.identity_id
      where x.ended_at is null),'[]'::jsonb),
    'vacation',cfg.vacation_started_at is not null,'configRev',cfg.config_version::text,
    'serverAt',statement_timestamp(),
    'refreshMinutes',cfg.refresh_sec/60,'reviewTimes',cfg.review_times,
    'spent',(select coalesce(sum(coalesce(accounted_tokens,0)),0) from showcase_private.showcase_operations
      where budget_day=(statement_timestamp() at time zone 'Europe/Rome')::date and provider='keepa')
  );
end
$$;

create or replace function showcase_private.admin_replay(p_session uuid,p_offer bigint,p_rev bigint)
returns boolean language plpgsql security definer set search_path=pg_catalog,showcase_private as $$
declare valid boolean;
begin
  perform showcase_private.authorize_admin(p_session);
  select (o.status='open' and e.result='eligible' and e.valid_until>statement_timestamp()
    and i.asin is not null and i.marketplace='amazon-it' and i.redirect_status in ('clear','editor_verified')
    and e.commercial_rev=i.commercial_rev and e.acquisition_key=i.acquisition_key
    and (r.record_class,r.previous_min_cents,r.valid90_seconds,r.average90_cents) is not distinct from
      (e.record_class,e.previous_min_cents,e.valid90_seconds,e.avg90_cents)) into strict valid
  from showcase_private.showcase_offers o join showcase_private.showcase_identities i on o.identity_id=i.id
  join showcase_private.showcase_evaluations e on o.latest_evaluation_id=e.id
  cross join lateral showcase_private.replay_economics(e.id) r where o.id=p_offer and o.rev=p_rev;
  return valid;
end
$$;

create or replace function showcase_private.admin_review(p_session uuid,p_event text,p_offer bigint,p_rev bigint,
  p_asin text,p_total integer,p_matches boolean)
returns boolean language plpgsql security definer set search_path=pg_catalog,showcase_private as $$
declare matched boolean; actor uuid;
begin
  actor:=showcase_private.authorize_admin(p_session);
  matched:=showcase_private.review_amazon_offer(p_session,p_event,p_offer,p_rev,p_asin,'amazon-it',p_total,p_matches);
  if matched then
    update showcase_private.showcase_offers o set status='open',rev=rev+1
      where o.id=p_offer and o.rev=p_rev and o.status='suspended' and exists (
        select from showcase_private.showcase_events a
        where a.event_key=p_event and a.evaluation_id=o.latest_evaluation_id and a.reason_code='verified'
          and a.id=(select max(b.id) from showcase_private.showcase_events b
            where b.evaluation_id=o.latest_evaluation_id and b.event_type='amazon_check')
      );
  end if;
  insert into showcase_private.showcase_events(event_key,event_type,actor_type,entity_type,entity_key,actor_id,
    evaluation_id,offer_id,new_state)
    select p_event||':evidence','amazon_review_evidence','admin','offer',p_offer::text,actor,a.evaluation_id,p_offer,
      jsonb_build_object('observed_asin',p_asin,'observed_total_cents',p_total,'checklist_match',p_matches)
    from showcase_private.showcase_events a where a.event_key=p_event and a.actor_id=actor and a.offer_id=p_offer
      and a.event_type='amazon_check' on conflict(event_key) do nothing;
  return matched;
end
$$;

create or replace function showcase_private.admin_remove(p_session uuid,p_event text,p_offer bigint,p_rev bigint,
  p_reason text,p_close boolean)
returns void language plpgsql security definer set search_path=pg_catalog,showcase_private as $$
declare actor uuid;
begin
  if p_close then
    perform showcase_private.withdraw_offer(p_session,p_event,p_offer,p_rev,p_reason);
    return;
  end if;
  actor:=showcase_private.authorize_admin(p_session);
  perform 1 from showcase_private.showcase_settings where id=1 for update;
  update showcase_private.showcase_offers set status='suspended',rev=rev+1
    where id=p_offer and rev=p_rev and status='open' and nullif(btrim(p_reason),'') is not null;
  if not found then raise exception 'Sospensione non valida'; end if;
  delete from showcase_private.showcase_positions where offer_id=p_offer;
  insert into showcase_private.showcase_events(event_key,event_type,actor_type,entity_type,entity_key,actor_id,offer_id,reason_code)
    values(p_event,'suspend','admin','offer',p_offer::text,actor,p_offer,p_reason);
end
$$;

create or replace function showcase_private.admin_exclusion_target(p_session uuid,p_offer bigint,p_rev bigint)
returns table(identity text,family text) language plpgsql security definer set search_path=pg_catalog,showcase_private as $$
begin
  perform showcase_private.authorize_admin(p_session);
  perform 1 from showcase_private.showcase_settings where id=1 for update;
  return query select i.id::text,i.family_key::text from showcase_private.showcase_offers o
    join showcase_private.showcase_identities i on i.id=o.identity_id where o.id=p_offer and o.rev=p_rev;
  if not found then raise exception 'Offerta modificata'; end if;
end
$$;

create or replace function showcase_private.admin_needs_confirmation(p_session uuid,p_offer bigint,p_rev bigint)
returns boolean language plpgsql security definer set search_path=pg_catalog,showcase_private as $$
declare needed boolean;
begin
  perform showcase_private.authorize_admin(p_session);
  perform 1 from showcase_private.showcase_settings where id=1 for update;
  select e.anomalies<>'{}' or e.total_cents::bigint*100<e.previous_min_cents::bigint*70
    or e.shipping_cents::bigint*10>e.total_cents into strict needed
    from showcase_private.showcase_evaluations e join showcase_private.showcase_offers o on o.latest_evaluation_id=e.id
    where o.id=p_offer and o.rev=p_rev;
  return coalesce(needed,false);
end
$$;

create or replace function showcase_private.admin_place(p_session uuid,p_event text,p_offer bigint,p_rev bigint,
  p_position_rev bigint,p_section text,p_slot smallint,p_confirmation uuid)
returns bigint language plpgsql security definer set search_path=pg_catalog,showcase_private as $$
begin
  if showcase_private.admin_needs_confirmation(p_session,p_offer,p_rev) then
    perform showcase_private.consume_confirmation(p_session,p_confirmation,'anomaly',p_offer::text,p_rev);
  end if;
  if p_section='published' and exists (
    select from showcase_private.showcase_positions p join showcase_private.showcase_offers o on o.id=p.offer_id
    cross join showcase_private.showcase_settings cfg where p.offer_id=p_offer and p.section='reserve' and (
      o.latest_evaluation_id=p.approval_evaluation_id or
      coalesce(p.grace_deadline,p.editorial_deadline)<=
        showcase_private.editorial_clock(statement_timestamp(),cfg.vacation_started_at,cfg.paused_total_sec)
    )
  ) then raise exception 'La riserva richiede un nuovo ricontrollo completo'; end if;
  return showcase_private.place_offer(p_session,p_event,p_offer,p_rev,p_position_rev,p_section,p_slot,null);
end
$$;

create or replace function showcase_private.admin_replace(p_session uuid,p_event text,p_reserve bigint,p_rev bigint,
  p_position_rev bigint,p_previous bigint,p_previous_rev bigint,p_previous_position_rev bigint,p_confirmation uuid)
returns bigint language plpgsql security definer set search_path=pg_catalog,showcase_private as $$
declare vacancy smallint;
begin
  perform showcase_private.authorize_admin(p_session);
  perform 1 from showcase_private.showcase_settings where id=1 for update;
  select occupied.slot into strict vacancy from showcase_private.showcase_positions occupied
    join showcase_private.showcase_positions reserve on reserve.root_category_id=occupied.root_category_id
    where occupied.offer_id=p_previous and occupied.section='published' and occupied.rev=p_previous_position_rev
      and reserve.offer_id=p_reserve and reserve.section='reserve' and reserve.rev=p_position_rev;
  perform showcase_private.withdraw_offer(p_session,p_event||':withdraw',p_previous,p_previous_rev,'editorial_replacement');
  return showcase_private.admin_place(p_session,p_event,p_reserve,p_rev,p_position_rev,'published',vacancy,p_confirmation);
end
$$;

create or replace function showcase_private.admin_vacation(p_session uuid,p_confirmation uuid,p_rev bigint,p_enable boolean)
returns void language plpgsql security definer set search_path=pg_catalog,showcase_private as $$
declare actor uuid; cfg showcase_private.showcase_settings%rowtype; at_time timestamptz:=statement_timestamp();
begin
  actor:=showcase_private.authorize_admin(p_session);
  select * into strict cfg from showcase_private.showcase_settings where id=1 for update;
  if cfg.config_version<>p_rev or p_enable=(cfg.vacation_started_at is not null) then raise exception 'Configurazione superata'; end if;
  perform showcase_private.consume_confirmation(p_session,p_confirmation,'vacation','settings',p_rev);
  update showcase_private.showcase_settings set
    vacation_started_at=case when p_enable then at_time end,
    paused_total_sec=paused_total_sec+case when p_enable then 0 else floor(extract(epoch from at_time-cfg.vacation_started_at))::bigint end,
    config_version=config_version+1 where id=1;
  insert into showcase_private.showcase_events(event_key,event_type,actor_type,entity_type,entity_key,actor_id,new_state)
    values(gen_random_uuid()::text,'vacation','admin','settings','1',actor,jsonb_build_object('enabled',p_enable));
end
$$;
set local role postgres;
revoke all on function showcase_private.admin_test_target(),showcase_private.admin_membership(uuid,uuid),
  showcase_private.check_admin_binding(uuid,uuid,uuid,timestamptz),showcase_private.close_admin_session(uuid),
  showcase_private.admin_dashboard(uuid),showcase_private.admin_place(uuid,text,bigint,bigint,bigint,text,smallint,uuid),
  showcase_private.admin_vacation(uuid,uuid,bigint,boolean),showcase_private.admin_needs_confirmation(uuid,bigint,bigint),
  showcase_private.admin_review(uuid,text,bigint,bigint,text,integer,boolean),
  showcase_private.admin_remove(uuid,text,bigint,bigint,text,boolean),
  showcase_private.admin_exclusion_target(uuid,bigint,bigint),
  showcase_private.admin_replay(uuid,bigint,bigint),
  showcase_private.admin_replace(uuid,text,bigint,bigint,bigint,bigint,bigint,bigint,uuid)
  from public,anon,authenticated,service_role;
grant execute on function showcase_private.admin_test_target(),showcase_private.admin_membership(uuid,uuid),
  showcase_private.check_admin_binding(uuid,uuid,uuid,timestamptz),showcase_private.close_admin_session(uuid),
  showcase_private.admin_dashboard(uuid),showcase_private.admin_place(uuid,text,bigint,bigint,bigint,text,smallint,uuid),
  showcase_private.admin_vacation(uuid,uuid,bigint,boolean),showcase_private.admin_needs_confirmation(uuid,bigint,bigint),
  showcase_private.admin_review(uuid,text,bigint,bigint,text,integer,boolean),
  showcase_private.admin_remove(uuid,text,bigint,bigint,text,boolean),
  showcase_private.admin_exclusion_target(uuid,bigint,bigint),
  showcase_private.admin_replay(uuid,bigint,bigint),
  showcase_private.admin_replace(uuid,text,bigint,bigint,bigint,bigint,bigint,bigint,uuid) to showcase_admin;
revoke create on schema showcase_private from showcase_admin_rpc;
commit;
