begin;
set local search_path = showcase_private, pg_catalog;
grant create on schema showcase_private to showcase_admin_rpc,showcase_worker_rpc,showcase_reader_rpc;
do $$
declare t text;
begin
  foreach t in array array['showcase_settings','showcase_categories','showcase_brands','showcase_category_brands',
    'showcase_identities','showcase_evaluations','showcase_offers','showcase_positions','showcase_exclusions',
    'showcase_events','showcase_members','showcase_admin_sessions','showcase_notifications','showcase_operations'] loop
    execute format('create policy editor_rpc on showcase_private.%I to showcase_admin_rpc using (true) with check (true)',t);
  end loop;
  foreach t in array array['showcase_categories','showcase_brands','showcase_exclusions'] loop
    execute format('create policy worker_editor_read on showcase_private.%I for select to showcase_worker_rpc using (true)',t);
  end loop;
  foreach t in array array['showcase_settings','showcase_categories','showcase_brands','showcase_identities','showcase_evaluations',
    'showcase_offers','showcase_positions','showcase_exclusions'] loop
    execute format('create policy reader_projection on showcase_private.%I for select to showcase_reader_rpc using (true)',t);
  end loop;
end
$$;
grant select on showcase_settings,showcase_categories,showcase_brands,showcase_category_brands,showcase_identities,
  showcase_evaluations,showcase_offers,showcase_positions,showcase_exclusions,showcase_events,showcase_members,
  showcase_admin_sessions,showcase_operations,showcase_notifications to showcase_admin_rpc;
grant update on showcase_settings,showcase_identities,showcase_offers,showcase_positions,showcase_exclusions,
  showcase_admin_sessions,showcase_notifications to showcase_admin_rpc;
-- PostgreSQL requires UPDATE on at least one column for the membership row lock.
grant update(updated_at) on showcase_members to showcase_admin_rpc;
grant insert on showcase_positions,showcase_exclusions,showcase_events,showcase_admin_sessions to showcase_admin_rpc;
grant delete on showcase_positions to showcase_admin_rpc;
grant usage on sequence showcase_positions_id_seq,showcase_exclusions_id_seq,showcase_events_id_seq to showcase_admin_rpc;
grant select on showcase_categories,showcase_brands,showcase_exclusions to showcase_worker_rpc;
grant insert,update on showcase_offers,showcase_positions to showcase_worker_rpc;
grant usage on sequence showcase_offers_id_seq,showcase_positions_id_seq to showcase_worker_rpc;
grant select on showcase_settings,showcase_categories,showcase_brands,showcase_identities,showcase_evaluations,
  showcase_offers,showcase_positions,showcase_exclusions to showcase_reader_rpc;

set local role showcase_owner;
create function showcase_private.check_editorial_state() returns trigger
language plpgsql security definer set search_path = pg_catalog, showcase_private as $$
begin
  if exists (
    select from showcase_private.showcase_positions p
    join showcase_private.showcase_offers o on o.id=p.offer_id
    join showcase_private.showcase_identities i on i.id=p.identity_id
    join showcase_private.showcase_categories c on c.id=p.root_category_id
    join showcase_private.showcase_evaluations e on e.id=o.latest_evaluation_id
    left join showcase_private.showcase_evaluations a on a.id=p.approval_evaluation_id
    left join showcase_private.showcase_categories sc on sc.id=i.subcategory_id
    where o.status<>'open' or e.result<>'eligible' or e.commercial_rev<>i.commercial_rev
      or (p.root_category_id,p.brand_id,p.family_key) is distinct from (i.category_id,i.brand_id,i.family_key)
      or p.slot>case p.section when 'published' then least(c.published_limit,sc.published_limit)
                               when 'reserve' then least(c.reserve_limit,sc.reserve_limit)
                               else least(c.opportunity_limit,sc.opportunity_limit) end
      or (p.section<>'opportunity' and (p.approved_commercial_rev is distinct from i.commercial_rev
        or a.commercial_rev is distinct from i.commercial_rev or a.result<>'eligible'
        or i.redirect_status not in ('clear','editor_verified')))
      or (p.top_rank is not null and e.record_class not in ('absolute','365','180'))
  ) or exists (
    select from showcase_private.showcase_positions where section='published'
    group by root_category_id,brand_id having count(*)>2
  ) or exists (
    select from showcase_private.showcase_positions p join showcase_private.showcase_identities i on i.id=p.identity_id
    join showcase_private.showcase_categories c on c.id=p.root_category_id
    left join showcase_private.showcase_categories sc on sc.id=i.subcategory_id
    where p.section='published' and c.root_slot<>1 and coalesce(sc.prefer_diversification,c.prefer_diversification,false)
      and i.subcategory_id is not null and nullif(btrim(p.override_reason),'') is null
    group by i.subcategory_id having count(*)>2
  ) or exists (
    select from showcase_private.showcase_positions p join showcase_private.showcase_identities i on i.id=p.identity_id
    join showcase_private.showcase_categories c on c.id=p.root_category_id
    join showcase_private.showcase_brands b on b.id=p.brand_id
    join showcase_private.showcase_offers o on o.id=p.offer_id
    join showcase_private.showcase_evaluations e on e.id=o.latest_evaluation_id
    left join showcase_private.showcase_categories sc on sc.id=i.subcategory_id
    where not c.enabled or not b.enabled or sc.enabled is false
      or e.avg90_cents<coalesce(sc.min_avg90_cents,c.min_avg90_cents)
      or exists(select from showcase_private.showcase_exclusions x where x.ended_at is null and
        (x.family_key=i.family_key or (x.identity_id=i.id and (x.scope='identity' or
          (x.scope='offer' and (x.offer_id=o.id or e.total_cents::bigint*100>x.excluded_price_cents::bigint*97))))))
  ) then raise exception 'Vincolo editoriale Vetrine violato' using errcode='23514'; end if;
  return null;
end
$$;
create constraint trigger showcase_positions_integrity after insert or update or delete on showcase_positions
  deferrable initially deferred for each row execute function showcase_private.check_editorial_state();
create constraint trigger showcase_offers_integrity after update on showcase_offers
  deferrable initially deferred for each row execute function showcase_private.check_editorial_state();
create constraint trigger showcase_identity_integrity after update on showcase_identities
  deferrable initially deferred for each row execute function showcase_private.check_editorial_state();
create constraint trigger showcase_category_integrity after update on showcase_categories
  deferrable initially deferred for each row execute function showcase_private.check_editorial_state();
create constraint trigger showcase_brand_integrity after update on showcase_brands
  deferrable initially deferred for each row execute function showcase_private.check_editorial_state();
create constraint trigger showcase_exclusion_integrity after insert or update on showcase_exclusions
  deferrable initially deferred for each row execute function showcase_private.check_editorial_state();
create function showcase_private.check_category_parent() returns trigger language plpgsql
set search_path = pg_catalog, showcase_private as $$
begin
  if new.parent_id is not null and not exists(select from showcase_private.showcase_categories
    where id=new.parent_id and root_slot is not null) then raise exception 'Sottocategoria senza radice'; end if;
  if tg_op='UPDATE' and (new.parent_id,new.root_slot) is distinct from (old.parent_id,old.root_slot) then
    raise exception 'La gerarchia di una categoria esistente non si modifica';
  end if;
  return new;
end
$$;
create trigger showcase_category_parent before insert or update on showcase_categories
  for each row execute function showcase_private.check_category_parent();

create function showcase_private.editorial_clock(at_time timestamptz, paused_at timestamptz, paused_seconds bigint)
returns bigint language sql immutable set search_path = pg_catalog
as $$ select floor(extract(epoch from least(at_time,paused_at)))::bigint-paused_seconds $$;
create function showcase_private.economic_deadline(observed timestamptz, ordinary timestamptz)
returns timestamptz language sql stable set search_path = pg_catalog as $$
 select case when (observed at time zone 'Europe/Rome')::time >= time '23:00'
   then greatest(ordinary,(((observed at time zone 'Europe/Rome')::date+1)+time '07:00') at time zone 'Europe/Rome')
   else ordinary end
$$;
grant execute on function showcase_private.editorial_clock(timestamptz,timestamptz,bigint),showcase_private.economic_deadline(timestamptz,timestamptz)
  to showcase_admin_rpc,showcase_worker_rpc,showcase_reader_rpc;

set local role postgres;
-- Managed auth schema: postgres can read session metadata but cannot delegate schema USAGE.
-- Expose only this boolean to the NOLOGIN admin RPC owner.
create function showcase_private.auth_session_exists(p_session uuid,p_user uuid) returns boolean
language sql stable security definer set search_path = pg_catalog as $$
  select exists(select from auth.sessions where id=p_session and user_id=p_user)
$$;
revoke all on function showcase_private.auth_session_exists(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function showcase_private.auth_session_exists(uuid,uuid) to showcase_admin_rpc;
set local role showcase_admin_rpc;
-- The dedicated server caller must verify the signed JWT before invoking this boundary.
create function showcase_private.open_admin_session(p_user uuid,p_auth_session uuid,p_aal text,p_verified timestamptz)
returns uuid language plpgsql security definer set search_path = pg_catalog, showcase_private as $$
declare m showcase_private.showcase_members%rowtype; session_id uuid;
begin
  select * into m from showcase_private.showcase_members where user_id=p_user for share;
  if not found or not m.enabled or m.role<>'admin' or p_aal is distinct from 'aal2' or
     (p_verified<=statement_timestamp()) is not true or
     not showcase_private.auth_session_exists(p_auth_session,p_user) then raise exception 'Sessione Auth non ammessa' using errcode='42501'; end if;
  insert into showcase_private.showcase_admin_sessions(kind,auth_session_id,user_id,member_rev,issued_at,last_seen_at,expires_at,mfa_verified_at)
    values('session',p_auth_session,p_user,m.rev,statement_timestamp(),statement_timestamp(),statement_timestamp()+interval '8 hours',p_verified)
    on conflict(auth_session_id) where kind='session' do nothing returning id into session_id;
  if session_id is null then
    select id into strict session_id from showcase_private.showcase_admin_sessions where kind='session' and auth_session_id=p_auth_session;
  end if;
  return session_id;
end
$$;
create function showcase_private.authorize_admin(p_session uuid) returns uuid language plpgsql
set search_path = pg_catalog, showcase_private as $$
declare m showcase_private.showcase_members%rowtype; s showcase_private.showcase_admin_sessions%rowtype;
begin
  select m1.* into m from showcase_private.showcase_members m1
    join showcase_private.showcase_admin_sessions s1 on s1.user_id=m1.user_id
    where s1.id=p_session and s1.kind='session' for share of m1;
  select * into s from showcase_private.showcase_admin_sessions where id=p_session and kind='session' for update;
  if (m.enabled and m.role='admin' and m.rev=s.member_rev and s.revoked_at is null
      and statement_timestamp()<s.expires_at and statement_timestamp()<s.last_seen_at+interval '30 minutes'
      and showcase_private.auth_session_exists(s.auth_session_id,s.user_id)) is not true then
    raise exception 'Sessione amministrativa scaduta o revocata' using errcode='42501';
  end if;
  update showcase_private.showcase_admin_sessions set last_seen_at=statement_timestamp() where id=s.id;
  return s.user_id;
end
$$;
create function showcase_private.request_confirmation(p_session uuid,p_action text,p_resource text,p_version bigint)
returns uuid language plpgsql security definer set search_path = pg_catalog, showcase_private as $$
declare actor uuid; c uuid;
begin
  actor:=showcase_private.authorize_admin(p_session);
  insert into showcase_private.showcase_admin_sessions(kind,auth_session_id,user_id,parent_session_id,member_rev,issued_at,last_seen_at,
     expires_at,mfa_verified_at,action_code,resource_key,expected_rev)
  select 'confirmation',auth_session_id,actor,id,member_rev,statement_timestamp(),statement_timestamp(),
     least(expires_at,mfa_verified_at+interval '10 minutes'),mfa_verified_at,p_action,p_resource,p_version
  from showcase_private.showcase_admin_sessions where id=p_session and mfa_verified_at>statement_timestamp()-interval '10 minutes'
  returning id into c;
  if c is null then raise exception 'È richiesta una nuova verifica MFA' using errcode='42501'; end if;
  return c;
end
$$;
create function showcase_private.consume_confirmation(p_session uuid,p_confirmation uuid,p_action text,p_resource text,p_version bigint)
returns void language plpgsql set search_path = pg_catalog, showcase_private as $$
begin
  update showcase_private.showcase_admin_sessions set consumed_at=statement_timestamp()
    where id=p_confirmation and kind='confirmation' and parent_session_id=p_session and action_code=p_action
      and resource_key=p_resource and expected_rev=p_version and consumed_at is null and revoked_at is null
      and expires_at>statement_timestamp();
  if not found then raise exception 'Conferma assente, scaduta o già consumata' using errcode='42501'; end if;
end
$$;

create function showcase_private.classify_identity(p_session uuid,p_identity bigint,p_version bigint,p_category bigint,p_subcategory bigint,
  p_brand bigint,p_family uuid,p_verify_redirect boolean,p_confirmation uuid)
returns bigint language plpgsql security definer set search_path = pg_catalog, showcase_private as $$
declare actor uuid; before showcase_private.showcase_identities%rowtype;
begin
  actor:=showcase_private.authorize_admin(p_session);
  perform 1 from showcase_private.showcase_settings where id=1 for update;
  select * into strict before from showcase_private.showcase_identities where id=p_identity for update;
  if before.commercial_rev<>p_version or p_family is null or not exists (
    select from showcase_private.showcase_categories where id=p_category and root_slot is not null
  ) then raise exception 'Classificazione obsoleta o non valida'; end if;
  if before.family_key is not null and before.family_key<>p_family or p_verify_redirect then
    perform showcase_private.consume_confirmation(p_session,p_confirmation,'classify',p_identity::text,p_version);
  end if;
  if p_verify_redirect and before.redirect_status='redirect' then raise exception 'ASIN in redirect'; end if;
  if before.family_key is not null and before.family_key<>p_family then
    insert into showcase_private.showcase_exclusions(scope,family_key,reason_code,actor_id)
      select 'family',p_family,reason_code,actor from showcase_private.showcase_exclusions
      where family_key=before.family_key and ended_at is null
      on conflict (family_key) where scope='family' and ended_at is null do nothing;
  end if;
  delete from showcase_private.showcase_positions where identity_id=p_identity or (
    family_key=p_family and exists(select from showcase_private.showcase_exclusions where family_key=p_family and ended_at is null));
  update showcase_private.showcase_offers set status='suspended',rev=rev+1 where identity_id=p_identity and status='open';
  update showcase_private.showcase_identities set category_id=p_category,subcategory_id=p_subcategory,brand_id=p_brand,
    family_key=p_family,family_status='verified',commercial_rev=commercial_rev+1,
    redirect_status=case when p_verify_redirect then 'editor_verified' else redirect_status end where id=p_identity;
  insert into showcase_private.showcase_events(event_key,event_type,actor_type,entity_type,entity_key,actor_id,previous_state,new_state)
    values(gen_random_uuid()::text,'classify','admin','identity',p_identity::text,actor,
      jsonb_build_object('family',before.family_key,'rev',p_version),jsonb_build_object('family',p_family,'rev',p_version+1));
  return p_version+1;
end
$$;

create function showcase_private.place_offer(p_session uuid,p_event text,p_offer bigint,p_offer_rev bigint,p_position_rev bigint,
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

create function showcase_private.set_top(p_session uuid,p_event text,p_position bigint,p_rev bigint,p_rank smallint)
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
    and coalesce(p.grace_deadline,p.editorial_deadline)>showcase_private.editorial_clock(statement_timestamp(),cfg.vacation_started_at,cfg.paused_total_sec)));
  if not found then raise exception 'Posizione non valida per la Top 5'; end if;
  insert into showcase_private.showcase_events(event_key,event_type,actor_type,entity_type,entity_key,actor_id,new_state)
    values(p_event,'top','admin','position',p_position::text,actor,jsonb_build_object('rank',p_rank));
end
$$;

create function showcase_private.exclude_offers(p_session uuid,p_scope text,p_identity bigint,p_offer bigint,p_family uuid,p_reason text,p_confirmation uuid)
returns bigint language plpgsql security definer set search_path = pg_catalog, showcase_private as $$
declare actor uuid; version bigint; result_id bigint; excluded_price integer;
begin
  actor:=showcase_private.authorize_admin(p_session);
  select config_version into strict version from showcase_private.showcase_settings where id=1 for update;
  if p_scope='family' then
    perform showcase_private.consume_confirmation(p_session,p_confirmation,'exclude_family',p_family::text,version);
    if not exists(select from showcase_private.showcase_identities where family_key=p_family and family_status='verified') then raise exception 'Famiglia non verificata'; end if;
  elsif p_scope='offer' then
    select e.total_cents into strict excluded_price from showcase_private.showcase_offers o
      join showcase_private.showcase_evaluations e on e.id=o.latest_evaluation_id where o.id=p_offer and o.identity_id=p_identity;
  end if;
  insert into showcase_private.showcase_exclusions(scope,identity_id,offer_id,family_key,excluded_price_cents,reason_code,actor_id)
    values(p_scope,p_identity,p_offer,p_family,excluded_price,p_reason,actor) returning id into result_id;
  delete from showcase_private.showcase_positions where (p_scope='family' and family_key=p_family)
    or (p_scope='identity' and identity_id=p_identity) or (p_scope='offer' and offer_id=p_offer);
  insert into showcase_private.showcase_events(event_key,event_type,actor_type,entity_type,entity_key,actor_id,reason_code)
    values(gen_random_uuid()::text,'exclude','admin','exclusion',result_id::text,actor,p_reason);
  return result_id;
end
$$;

create function showcase_private.end_exclusion(p_session uuid,p_id bigint,p_rev bigint)
returns void language plpgsql security definer set search_path = pg_catalog, showcase_private as $$
declare actor uuid;
begin
  actor:=showcase_private.authorize_admin(p_session);
  perform 1 from showcase_private.showcase_settings where id=1 for update;
  update showcase_private.showcase_exclusions set ended_at=statement_timestamp(),rev=rev+1
    where id=p_id and rev=p_rev and ended_at is null;
  if not found then raise exception 'Esclusione superata'; end if;
  insert into showcase_private.showcase_events(event_key,event_type,actor_type,entity_type,entity_key,actor_id)
    values(gen_random_uuid()::text,'end_exclusion','admin','exclusion',p_id::text,actor);
end
$$;

set local role postgres;
set local role showcase_worker_rpc;
create function showcase_private.apply_evaluation(p_event text,p_evaluation bigint,p_expected_offer_rev bigint)
returns bigint language plpgsql security definer set search_path = pg_catalog, showcase_private as $$
declare cfg showcase_private.showcase_settings%rowtype; i showcase_private.showcase_identities%rowtype;
  e showcase_private.showcase_evaluations%rowtype; previous showcase_private.showcase_evaluations%rowtype;
  o showcase_private.showcase_offers%rowtype; destination bigint; new_status text; stamp bigint; episode timestamptz;
begin
  select * into strict cfg from showcase_private.showcase_settings where id=1 for update;
  select offer_id into destination from showcase_private.showcase_events where event_key=p_event and evaluation_id=p_evaluation and event_type='evaluate';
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
    values(p_event,'evaluate','worker','identity',i.id::text,e.id,destination,jsonb_build_object('status',new_status));
  return destination;
end
$$;

create function showcase_private.promote_reserve(p_event text,p_reserve bigint,p_position_rev bigint,p_offer_rev bigint,p_slot smallint)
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
      and p.approved_commercial_rev=i.commercial_rev and e.id<>p.approval_evaluation_id) is not true then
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

set local role postgres;
set local role showcase_reader_rpc;
create function showcase_private.read_showcase()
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
      least(showcase_private.economic_deadline(e.observed_at,e.valid_until),
        case when s.vacation_started_at is null then to_timestamp(coalesce(p.grace_deadline,p.editorial_deadline)+s.paused_total_sec) end) expiration,
      case when p.top_deadline>s.editorial_now then
        case when s.vacation_started_at is null then to_timestamp(p.top_deadline+s.paused_total_sec) else 'infinity'::timestamptz end end top_expiration
    from live s cross join showcase_private.showcase_positions p
    join showcase_private.showcase_offers o on o.id=p.offer_id
    join showcase_private.showcase_evaluations e on e.id=o.latest_evaluation_id
    join showcase_private.showcase_identities i on i.id=p.identity_id
    join showcase_private.showcase_categories c on c.id=p.root_category_id
    join showcase_private.showcase_brands b on b.id=p.brand_id
    where p.section='published' and o.status='open' and e.result='eligible' and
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
grant execute on function showcase_private.open_admin_session(uuid,uuid,text,timestamptz),showcase_private.request_confirmation(uuid,text,text,bigint),
  showcase_private.classify_identity(uuid,bigint,bigint,bigint,bigint,bigint,uuid,boolean,uuid),
  showcase_private.place_offer(uuid,text,bigint,bigint,bigint,text,smallint,text),showcase_private.set_top(uuid,text,bigint,bigint,smallint),
  showcase_private.exclude_offers(uuid,text,bigint,bigint,uuid,text,uuid),showcase_private.end_exclusion(uuid,bigint,bigint) to showcase_admin;
grant execute on function showcase_private.apply_evaluation(text,bigint,bigint),showcase_private.promote_reserve(text,bigint,bigint,bigint,smallint) to showcase_worker;
grant execute on function showcase_private.read_showcase() to showcase_reader;
revoke create on schema showcase_private from showcase_admin_rpc,showcase_worker_rpc,showcase_reader_rpc;
commit;
