begin;
set local role postgres;
grant select(entity_type,category_id,previous_state) on showcase_private.showcase_events to showcase_worker_rpc;
grant create on schema showcase_private to showcase_worker_rpc;
set local role showcase_worker_rpc;

create or replace function showcase_private.reserve_runtime_recheck(
  p_key text,p_priority smallint,p_tokens integer,p_identity bigint,p_category bigint,p_trial boolean
) returns bigint language plpgsql security definer set search_path=pg_catalog,showcase_private as $$
declare cfg showcase_private.showcase_settings%rowtype;
begin
  if p_identity is null then raise exception 'Il ricontrollo richiede una identità'; end if;
  select * into strict cfg from showcase_private.showcase_settings where id=1 for update;
  if not showcase_private.runtime_worker_allowed(p_trial,cfg.worker_state,cfg.publication_state)
    or (statement_timestamp() at time zone 'Europe/Rome')::time<time '06:00' then return null; end if;
  perform pg_advisory_xact_lock(1739328502,1);
  if exists(select from showcase_private.showcase_operations where identity_id=p_identity and provider='keepa'
      and operation_type in ('recheck','simulated_recheck') and logical_key<>p_key
      and (status in ('sending','uncertain') or (status='reserved' and reservation_until>clock_timestamp()))) then
    raise exception 'Ricontrollo precedente non riconciliato';
  end if;
  return showcase_private.reserve_keepa(p_key,1::smallint,1,'recheck',not p_trial,p_priority,p_tokens,p_identity,p_category);
end
$$;

set local role postgres;
revoke create on schema showcase_private from showcase_worker_rpc;
commit;
