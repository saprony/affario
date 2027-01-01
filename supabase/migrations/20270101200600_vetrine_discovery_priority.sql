begin;
set local role postgres;
set local role showcase_owner;
create table showcase_private.showcase_interactive_leases (
  id uuid primary key,
  expires_at timestamptz not null
);
alter table showcase_private.showcase_interactive_leases enable row level security;
create policy showcase_interactive_worker on showcase_private.showcase_interactive_leases
  to showcase_worker_rpc using (true) with check (true);
grant select,insert,delete on showcase_private.showcase_interactive_leases to showcase_worker_rpc;

set local role postgres;
grant create on schema showcase_private to showcase_worker_rpc;
set local role showcase_worker_rpc;

create function showcase_private.begin_runtime_interactive(p_id uuid,p_trial boolean) returns boolean
language plpgsql security definer set search_path=pg_catalog,showcase_private as $$
declare cfg showcase_private.showcase_settings%rowtype;
begin
  perform pg_advisory_xact_lock(1739328502,1);
  select * into strict cfg from showcase_private.showcase_settings where id=1;
  if not showcase_private.runtime_worker_allowed(p_trial,cfg.worker_state,cfg.publication_state) then return false; end if;
  delete from showcase_private.showcase_interactive_leases where expires_at<=clock_timestamp();
  insert into showcase_private.showcase_interactive_leases(id,expires_at)
    values(p_id,clock_timestamp()+interval '60 seconds') on conflict do nothing;
  return found;
end
$$;

create function showcase_private.end_runtime_interactive(p_id uuid) returns void
language sql security definer set search_path=pg_catalog,showcase_private as $$
  delete from showcase_private.showcase_interactive_leases where id=p_id
$$;

create function showcase_private.runtime_interactive_pending() returns boolean
language sql volatile security definer set search_path=pg_catalog,showcase_private as $$
  select exists(select from showcase_private.showcase_interactive_leases where expires_at>clock_timestamp())
$$;

create function showcase_private.reserve_runtime_discovery(p_term text,p_trial boolean) returns bigint
language plpgsql security definer set search_path=pg_catalog,showcase_private as $$
declare cfg showcase_private.showcase_settings%rowtype;
  moment timestamptz:=clock_timestamp(); term text;
begin
  term:=lower(regexp_replace(btrim(p_term),'[[:space:]]+',' ','g'));
  if term is null or length(term) not between 2 and 120 then raise exception 'Ricerca Vetrine non valida'; end if;
  select * into strict cfg from showcase_private.showcase_settings where id=1;
  if not showcase_private.runtime_worker_allowed(p_trial,cfg.worker_state,cfg.publication_state)
    or (moment at time zone 'Europe/Rome')::time<time '06:00' then return null; end if;
  return showcase_private.reserve_keepa(
    'discovery:'||(moment at time zone 'Europe/Rome')::date||':'||encode(sha256(convert_to(term,'UTF8')),'hex'),
    1::smallint,1,'discovery',not p_trial,3::smallint,10,null,null);
end
$$;

create function showcase_private.dispatch_runtime_keepa(p_id bigint,p_dispatch uuid,p_trial boolean)
returns boolean language plpgsql security definer set search_path=pg_catalog,showcase_private as $$
declare cfg showcase_private.showcase_settings%rowtype; a showcase_private.showcase_operations%rowtype;
begin
  perform pg_advisory_xact_lock(1739328502,1);
  select * into strict cfg from showcase_private.showcase_settings where id=1;
  if not showcase_private.runtime_worker_allowed(p_trial,cfg.worker_state,cfg.publication_state)
    or showcase_private.runtime_interactive_pending()
    or (clock_timestamp() at time zone 'Europe/Rome')::time<time '06:00' then return false; end if;
  select * into a from showcase_private.showcase_operations where id=p_id and provider='keepa' and kind='attempt'
    and operation_type in ('discovery','recheck') and trigger_type=case when p_trial then 'manual' else 'automatic' end;
  if not found or a.status<>'reserved' then return false; end if;
  return showcase_private.dispatch_keepa(p_id,1,1,p_dispatch,false);
end
$$;

set local role postgres;
grant execute on function showcase_private.begin_runtime_interactive(uuid,boolean),
  showcase_private.end_runtime_interactive(uuid),showcase_private.runtime_interactive_pending(),
  showcase_private.reserve_runtime_discovery(text,boolean),showcase_private.dispatch_runtime_keepa(bigint,uuid,boolean)
  to showcase_worker;
revoke create on schema showcase_private from showcase_worker_rpc;
commit;
