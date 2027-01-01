begin;
set local search_path = showcase_private, pg_catalog;
grant create on schema showcase_private to showcase_worker_rpc, showcase_admin_rpc;
grant select on showcase_settings,showcase_identities,showcase_evaluations,showcase_evidence_chunks,
  showcase_evaluation_evidence,showcase_offers,showcase_positions to showcase_worker_rpc;
grant insert,update on showcase_identities to showcase_worker_rpc;
grant insert on showcase_evaluations,showcase_evidence_chunks,showcase_evaluation_evidence to showcase_worker_rpc;
grant select,update on showcase_settings to showcase_worker_rpc;
grant update on showcase_offers to showcase_worker_rpc;
grant delete on showcase_positions to showcase_worker_rpc;
grant select(event_key,event_type,entity_key,evaluation_id,offer_id),insert on showcase_events to showcase_worker_rpc;
grant select on showcase_evaluations,showcase_evaluation_evidence,showcase_evidence_chunks to showcase_admin_rpc;
grant usage on sequence showcase_identities_id_seq,showcase_evaluations_id_seq,showcase_evidence_chunks_id_seq,showcase_events_id_seq to showcase_worker_rpc;
grant select(asin,amazon_domain) on public.products to showcase_worker_rpc;
grant select(id,asin,currency,requested_at) on public.keepa_snapshots to showcase_worker_rpc;
-- The existing Keepa tables use RLS; add narrowly scoped grants/policies for the RPC owner.
create policy showcase_exact_product on public.products for select to showcase_worker_rpc using (amazon_domain=8);
create policy showcase_exact_snapshot on public.keepa_snapshots for select to showcase_worker_rpc using (currency='EUR');

do $$
declare table_name text;
begin
  foreach table_name in array array['showcase_settings','showcase_identities','showcase_evaluations','showcase_evidence_chunks',
  'showcase_evaluation_evidence','showcase_offers','showcase_positions','showcase_events'] loop
    execute format('create policy worker_rpc on showcase_private.%I to showcase_worker_rpc using (true) with check (true)',table_name);
  end loop;
  foreach table_name in array array['showcase_evaluations','showcase_evidence_chunks','showcase_evaluation_evidence'] loop
    execute format('create policy admin_replay on showcase_private.%I for select to showcase_admin_rpc using (true)',table_name);
  end loop;
end
$$;

set local role showcase_worker_rpc;
-- Each retained segment describes an explicit known-price, unavailable or unknown interval.
-- JSON is the replayable interchange encoding; byte storage may be TOAST-compressed.
create function record_identity(p_asin text,p_returned_asin text,p_domain smallint,p_returned_domain smallint,
  p_currency text,p_acquisition text,p_observed timestamptz,p_payload jsonb,p_redirect text)
returns bigint language plpgsql security definer set search_path = pg_catalog, showcase_private as $$
declare previous showcase_private.showcase_identities%rowtype; resulting bigint; changed boolean;
begin
  perform 1 from showcase_private.showcase_settings where id=1 for update;
  if (p_asin=p_returned_asin and p_domain=8 and p_returned_domain=8 and p_currency='EUR'
      and p_observed<=statement_timestamp() and p_acquisition<>'' and jsonb_typeof(p_payload)='object'
      and p_redirect in ('clear','unknown','redirect')) is not true then
    raise exception 'Acquisizione commerciale incoerente';
  end if;
  select * into previous from showcase_private.showcase_identities
    where marketplace='amazon-it' and asin=p_asin for update;
  if not found then
    insert into showcase_private.showcase_identities(asin,family_status,redirect_status,identity_payload,source_provider,acquisition_key,source_observed_at)
      values(p_asin,'uncertain',p_redirect,p_payload,'keepa',p_acquisition,p_observed) returning id into resulting;
    return resulting;
  end if;
  if previous.source_observed_at>p_observed or (previous.source_observed_at=p_observed and previous.acquisition_key<>p_acquisition) then
    raise exception 'Acquisizione tardiva';
  end if;
  if previous.acquisition_key=p_acquisition then
    if previous.identity_payload is distinct from p_payload or previous.source_observed_at<>p_observed then
      raise exception 'Acquisizione duplicata con dati diversi';
    end if;
    return previous.id;
  end if;
  if previous.redirect_status='editor_verified' and p_redirect='unknown' and previous.identity_payload=p_payload then
    p_redirect:='editor_verified';
  end if;
  changed := (previous.identity_payload,previous.redirect_status) is distinct from (p_payload,p_redirect);
  if changed then
    delete from showcase_private.showcase_positions where identity_id=previous.id;
    update showcase_private.showcase_offers set status='suspended',rev=rev+1 where identity_id=previous.id and status='open';
    insert into showcase_private.showcase_events(event_key,event_type,actor_type,entity_type,entity_key,reason_code)
      values(gen_random_uuid()::text,'identity_invalidated','worker','identity',previous.id::text,'commercial_revision');
  end if;
  update showcase_private.showcase_identities set identity_payload=p_payload,redirect_status=p_redirect,
    acquisition_key=p_acquisition,source_observed_at=p_observed,updated_at=now(),
    commercial_rev=commercial_rev+changed::int where id=previous.id;
  return previous.id;
end
$$;

create function evidence_intervals(p_evaluation bigint)
returns table(span tstzrange, state text, cents integer)
language sql stable set search_path = pg_catalog, showcase_private as $$
  select tstzrange(greatest(l.clip_start,p.starts_at),least(l.clip_end,p.ends_at),'[)'), p.state,p.cents
  from showcase_private.showcase_evaluation_evidence l
  join showcase_private.showcase_evidence_chunks c on c.id=l.chunk_id
  cross join lateral jsonb_to_recordset(convert_from(c.evidence,'UTF8')::jsonb)
    as p(starts_at timestamptz,ends_at timestamptz,state text,cents integer)
  where l.evaluation_id=p_evaluation and l.use_code='history'
    and greatest(l.clip_start,p.starts_at)<least(l.clip_end,p.ends_at)
$$;

create function replay_economics(p_evaluation bigint)
returns table(record_class text, previous_min_cents integer, valid90_seconds bigint, average90_cents integer, q25_cents integer)
language sql stable set search_path = pg_catalog, showcase_private as $$
  with e as (select *, (manifest->>'episode_start')::timestamptz episode from showcase_private.showcase_evaluations where id=p_evaluation),
  points as materialized (select * from showcase_private.evidence_intervals(p_evaluation)),
  windows as (
    select rank, label, tstzrange(first_at,e.episode,'[)') coverage_window
    from e cross join lateral (values
      (1,'absolute',case when e.manifest->>'qualified_start'='true' then (e.manifest->>'source_start')::timestamptz end),
      (2,'365',e.observed_at-interval '8760 hours'),(3,'180',e.observed_at-interval '4320 hours'),
      (4,'90',e.observed_at-interval '2160 hours')) w(rank,label,first_at)
    where first_at<e.episode
  ), candidates as (
    select w.rank,w.label,min(p.cents) filter (where p.state='valid') prior
    from windows w join points p on p.span && w.coverage_window
    where p.state<>'unknown'
    group by w.rank,w.label,w.coverage_window
    having range_agg(p.span*w.coverage_window) @> w.coverage_window
  ), chosen as (
    select label,prior from candidates cross join e where e.total_cents::bigint*100<=prior::bigint*97 order by rank limit 1
  ), weighted as (
    select p.cents,sum(extract(epoch from upper(p.span*w.coverage_window)-lower(p.span*w.coverage_window))) seconds
    from points p cross join e cross join lateral (select tstzrange(e.observed_at-interval '2160 hours',e.observed_at,'[)') coverage_window) w
    where p.state='valid' and p.span && w.coverage_window group by p.cents
  ), amounts as (
    select *,sum(seconds) over (order by cents) cumulative,sum(seconds) over () seconds_total from weighted
  )
  select (select label from chosen),(select prior from chosen),coalesce(floor(sum(seconds)),0)::bigint,
    round(sum(cents*seconds)/nullif(sum(seconds),0))::integer,
    min(cents) filter (where cumulative>=seconds_total/4)
  from amounts
$$;

create function record_evaluation(p_data jsonb,p_chunks jsonb)
returns bigint language plpgsql security definer set search_path = pg_catalog, showcase_private as $$
declare e showcase_private.showcase_evaluations%rowtype; i showcase_private.showcase_identities%rowtype;
  cfg bigint; evaluation bigint; c jsonb; document jsonb; chunk bigint; segment tstzrange; clip tstzrange;
  bytes bytea; replay record; bad boolean; ordinal integer:=0; episode timestamptz;
begin
  select config_version into cfg from showcase_private.showcase_settings where id=1 for update;
  e:=jsonb_populate_record(null::showcase_private.showcase_evaluations,p_data);
  select * into strict i from showcase_private.showcase_identities where id=e.identity_id for update;
  if (e.commercial_rev=i.commercial_rev and e.acquisition_key=i.acquisition_key and e.provider=i.source_provider and
      e.observed_at=i.source_observed_at and e.config_version=cfg and e.license_version<>'' and
      jsonb_typeof(p_chunks)='array' and jsonb_array_length(p_chunks)<=1000 and
      e.evaluated_at<=statement_timestamp()) is not true then raise exception 'Valutazione superata o incoerente'; end if;
  if e.snapshot_id is not null and not exists(select from public.keepa_snapshots s
    where s.id=e.snapshot_id and s.asin=i.asin and s.currency='EUR' and s.requested_at<=e.acquired_at) then
    raise exception 'Snapshot incoerente';
  end if;
  if exists(select from showcase_private.showcase_evaluations where evaluation_key=e.evaluation_key) then
    raise exception 'Valutazione già registrata';
  end if;
  insert into showcase_private.showcase_evaluations(identity_id,commercial_rev,acquisition_key,provider,license_version,snapshot_id,
    category_id,subcategory_id,brand_id,origin,evaluation_key,observed_at,acquired_at,knowledge_cutoff_at,evaluated_at,valid_until,
    price_cents,shipping_cents,total_cents,avg90_cents,min90_cents,previous_min_cents,minimum_avg90_cents,target_cents,saving_cents,
    score,advice_code,result,record_class,reason_codes,anomalies,valid90_seconds,rules_version,algorithm_version,config_version,manifest)
  values(i.id,e.commercial_rev,e.acquisition_key,e.provider,e.license_version,e.snapshot_id,i.category_id,i.subcategory_id,i.brand_id,
    e.origin,e.evaluation_key,e.observed_at,e.acquired_at,e.knowledge_cutoff_at,e.evaluated_at,e.valid_until,e.price_cents,e.shipping_cents,
    e.total_cents,e.avg90_cents,e.min90_cents,e.previous_min_cents,e.minimum_avg90_cents,e.target_cents,e.saving_cents,e.score,e.advice_code,
    e.result,e.record_class,coalesce(e.reason_codes,'{}'),coalesce(e.anomalies,'{}'),e.valid90_seconds,e.rules_version,e.algorithm_version,e.config_version,e.manifest)
    returning id into evaluation;
  for c in select value from jsonb_array_elements(p_chunks) loop
    document:=c->'intervals';
    segment:=tstzrange((c->>'segment_start')::timestamptz,(c->>'segment_end')::timestamptz,'[)');
    clip:=tstzrange((c->>'clip_start')::timestamptz,(c->>'clip_end')::timestamptz,'[)');
    if (jsonb_typeof(document)='array' and jsonb_array_length(document) between 1 and 20000 and
         not lower_inf(segment) and not upper_inf(segment) and not isempty(clip) and clip <@ segment
         and upper(clip)<=e.knowledge_cutoff_at) is not true then raise exception 'Porzione di prova non valida'; end if;
    if exists(select from jsonb_to_recordset(document) as p(starts_at timestamptz,ends_at timestamptz,state text,cents integer)
      where (p.starts_at>=lower(segment) and p.ends_at<=upper(segment) and p.starts_at<p.ends_at and
        ((p.state='valid' and p.cents>0) or (p.state in ('unavailable','unknown') and p.cents is null))) is not true) then
      raise exception 'Intervallo di prova malformato';
    end if;
    bytes:=convert_to(document::text,'UTF8');
    insert into showcase_private.showcase_evidence_chunks(identity_id,provider,metric,license_version,encoding_version,segment_start,segment_end,evidence,point_count)
      values(i.id,e.provider,'buy_box_eur',e.license_version,'interval-json-v1',lower(segment),upper(segment),bytes,jsonb_array_length(document))
      on conflict (identity_id,provider,metric,license_version,encoding_version,segment_start,segment_end,digest) do nothing returning id into chunk;
    if chunk is null then
      select id into strict chunk from showcase_private.showcase_evidence_chunks
        where identity_id=i.id and provider=e.provider and metric='buy_box_eur' and license_version=e.license_version
          and encoding_version='interval-json-v1' and segment_start=lower(segment) and segment_end=upper(segment)
          and digest=sha256(bytes) and evidence=bytes;
    end if;
    ordinal:=ordinal+1;
    insert into showcase_private.showcase_evaluation_evidence values(evaluation,ordinal,chunk,c->>'use_code',lower(clip),upper(clip));
  end loop;
  select exists (
    select from (select span,lag(upper(span)) over(order by lower(span),upper(span)) prev
      from showcase_private.evidence_intervals(evaluation)) q where prev>lower(span)
  ) into bad;
  if bad then raise exception 'Intervalli di prova sovrapposti'; end if;
  if e.result='eligible' then
    episode:=(e.manifest->>'episode_start')::timestamptz;
    -- The episode must be fully known; its boundary and normalization revision are retained in the manifest.
    if episode is null or episode>=e.observed_at or not exists (
      select from showcase_private.evidence_intervals(evaluation) where state='valid'
      having range_agg(span) @> tstzrange(episode,e.observed_at,'[)')
    ) or not exists (
      select from showcase_private.evidence_intervals(evaluation)
      where upper(span)=e.observed_at and state='valid' and cents=e.total_cents
    ) or exists (
      select from (select cents,lag(cents) over (order by lower(span)) prior
        from showcase_private.evidence_intervals(evaluation)
        where span && tstzrange(episode,e.observed_at,'[)')) p where cents>prior
    ) or not exists (
      select from showcase_private.evidence_intervals(evaluation)
      where upper(span)=episode and (state='unavailable' or (state='valid' and cents <
        (select cents from showcase_private.evidence_intervals(evaluation) where lower(span)=episode and state='valid')))
    ) then raise exception 'Episodio continuo non dimostrato'; end if;
    select * into replay from showcase_private.replay_economics(evaluation);
    if (replay.record_class,replay.previous_min_cents,replay.valid90_seconds,replay.average90_cents) is distinct from
       (e.record_class,e.previous_min_cents,e.valid90_seconds,e.avg90_cents) then raise exception 'Replay economico incoerente'; end if;
  end if;
  return evaluation;
end
$$;
set local role postgres;
grant execute on function record_identity(text,text,smallint,smallint,text,text,timestamptz,jsonb,text),
  record_evaluation(jsonb,jsonb) to showcase_worker;
grant execute on function evidence_intervals(bigint),replay_economics(bigint) to showcase_admin_rpc;
revoke create on schema showcase_private from showcase_worker_rpc, showcase_admin_rpc;
commit;
