begin;
set local search_path = showcase_private, pg_catalog;
grant create on schema showcase_private to showcase_maintenance_rpc;
do $$
declare t text;
begin
  foreach t in array array['showcase_settings','showcase_positions','showcase_offers','showcase_evaluations','showcase_evaluation_evidence',
    'showcase_evidence_chunks','showcase_events','showcase_exclusions','showcase_admin_sessions','showcase_notifications','showcase_operations'] loop
    execute format('create policy maintenance_rpc on showcase_private.%I to showcase_maintenance_rpc using (true) with check (true)',t);
    execute format('grant select on showcase_private.%I to showcase_maintenance_rpc',t);
  end loop;
end
$$;
grant update on showcase_settings,showcase_offers,showcase_events to showcase_maintenance_rpc;
grant delete on showcase_positions,showcase_offers,showcase_evaluations,showcase_evidence_chunks,showcase_events,
  showcase_exclusions,showcase_admin_sessions,showcase_notifications,showcase_operations to showcase_maintenance_rpc;
grant insert,update on showcase_operations to showcase_maintenance_rpc;
grant usage on sequence showcase_operations_id_seq to showcase_maintenance_rpc;

set local role showcase_maintenance_rpc;
create function showcase_private.purge_expired() returns jsonb language plpgsql security definer
set search_path = pg_catalog, showcase_private as $$
declare cutoff timestamptz:=statement_timestamp(); e_count bigint; c_count bigint;
begin
  -- Same ordering as editor; budget code does not acquire the editorial lock after the ledger lock.
  perform 1 from showcase_private.showcase_settings where id=1 for update;
  perform pg_advisory_xact_lock(1739328502,1);
  delete from showcase_private.showcase_admin_sessions where coalesce(revoked_at,expires_at)<cutoff-interval '7 days';
  delete from showcase_private.showcase_notifications where resolved_at<cutoff-interval '90 days';
  delete from showcase_private.showcase_events where occurred_at<cutoff-case
    when event_type='technical_log' then interval '30 days'
    when event_type='technical_anomaly' then interval '90 days' else interval '36 months' end;
  delete from showcase_private.showcase_exclusions where ended_at<cutoff-interval '36 months';
  delete from showcase_private.showcase_offers o where o.closed_at<cutoff-interval '30 days'
    and not exists(select from showcase_private.showcase_positions where offer_id=o.id)
    and not exists(select from showcase_private.showcase_events where offer_id=o.id)
    and not exists(select from showcase_private.showcase_exclusions where offer_id=o.id);
  delete from showcase_private.showcase_evaluations e where e.evaluated_at<cutoff-case
    when e.result='eligible' then interval '30 days' else interval '7 days' end
    and not exists(select from showcase_private.showcase_offers where e.id in (opening_evaluation_id,latest_evaluation_id))
    and not exists(select from showcase_private.showcase_positions where approval_evaluation_id=e.id)
    and not exists(select from showcase_private.showcase_events where evaluation_id=e.id);
  get diagnostics e_count=row_count;
  delete from showcase_private.showcase_evidence_chunks c
    where c.created_at<cutoff-interval '7 days' and not exists(select from showcase_private.showcase_evaluation_evidence where chunk_id=c.id);
  get diagnostics c_count=row_count;
  -- Compact charges per actual dispatch day; keep an independent replay barrier.
  with removed as (
    delete from showcase_private.showcase_operations o
    where kind='attempt' and status in ('settled','released') and cost_status<>'assumed'
      and completed_at<cutoff-case when error_code is null then interval '30 days' else interval '90 days' end
      and not exists(select from showcase_private.showcase_operations active
        where active.provider=o.provider and active.logical_key=o.logical_key and active.kind='attempt'
          and active.status in ('reserved','sending','uncertain'))
    returning *
  ), tombstones as (
    insert into showcase_private.showcase_operations(kind,logical_key,operation_type,trigger_type,provider,status,cost_status,
      priority,lease_generation,rollup_counts,completed_at)
    select 'rollup',logical_key,'anti_replay','automatic',provider,'released','none',
      0,max(lease_generation),'{}'::jsonb,max(completed_at)
    from removed group by provider,logical_key
    on conflict(provider,kind,logical_key) where kind<>'attempt' do update set
      completed_at=greatest(showcase_private.showcase_operations.completed_at,excluded.completed_at)
  )
  insert into showcase_private.showcase_operations(kind,logical_key,operation_type,trigger_type,provider,status,cost_status,
    category_id,priority,budget_day,accounted_tokens,lease_generation,rollup_counts,completed_at)
  select 'rollup','daily:'||budget_day||':'||operation_type||':'||coalesce(category_id::text,'-'),
    operation_type,'automatic',provider,'settled','certain',category_id,0,budget_day,sum(accounted_tokens),
    max(lease_generation),jsonb_build_object('attempts',count(*)),max(completed_at)
  from removed where accounted_tokens is not null group by provider,budget_day,operation_type,category_id
  on conflict(provider,kind,logical_key) where kind<>'attempt' do update set
    accounted_tokens=showcase_private.showcase_operations.accounted_tokens+excluded.accounted_tokens,
    rollup_counts=jsonb_build_object('attempts',(showcase_private.showcase_operations.rollup_counts->>'attempts')::bigint+
      (excluded.rollup_counts->>'attempts')::bigint),
    completed_at=greatest(showcase_private.showcase_operations.completed_at,excluded.completed_at);
  delete from showcase_private.showcase_operations where kind='rollup' and completed_at<cutoff-interval '24 months';
  return jsonb_build_object('evaluations',e_count,'chunks',c_count);
end
$$;

create function showcase_private.purge_evidence_source(p_source text,p_identity bigint) returns bigint language plpgsql security definer
set search_path = pg_catalog, showcase_private as $$
declare removed bigint; affected bigint[];
begin
  if p_source is null or p_source='' then raise exception 'Fonte richiesta'; end if;
  perform 1 from showcase_private.showcase_settings where id=1 for update;
  select array_agg(id) into affected from showcase_private.showcase_evaluations
    where provider=p_source and (p_identity is null or identity_id=p_identity);
  if exists(select from showcase_private.showcase_offers o
    where (o.opening_evaluation_id=any(affected))<>(o.latest_evaluation_id=any(affected))) then
    raise exception 'Episodio con provenienze miste da risolvere esplicitamente';
  end if;
  delete from showcase_private.showcase_positions where approval_evaluation_id=any(affected) or offer_id in (
    select id from showcase_private.showcase_offers where opening_evaluation_id=any(affected));
  update showcase_private.showcase_events set evaluation_id=null,previous_state=null,new_state=null,reason_code='source_purge'
    where evaluation_id=any(affected);
  update showcase_private.showcase_events set offer_id=null,previous_state=null,new_state=null,reason_code='source_purge'
    where offer_id in (select id from showcase_private.showcase_offers where opening_evaluation_id=any(affected));
  delete from showcase_private.showcase_exclusions where offer_id in (
    select id from showcase_private.showcase_offers where opening_evaluation_id=any(affected));
  delete from showcase_private.showcase_offers where opening_evaluation_id=any(affected);
  delete from showcase_private.showcase_evaluations where id=any(affected);
  get diagnostics removed=row_count;
  delete from showcase_private.showcase_evidence_chunks
    where provider=p_source and (p_identity is null or identity_id=p_identity);
  return removed;
end
$$;
set local role postgres;
grant execute on function showcase_private.purge_expired(),showcase_private.purge_evidence_source(text,bigint) to showcase_maintenance;
revoke create on schema showcase_private from showcase_maintenance_rpc;
commit;
