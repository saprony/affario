begin;
create unique index products_showcase_asin_domain_uidx on public.products(asin,amazon_domain);
grant references(asin,amazon_domain) on public.products to showcase_owner;
grant references(id) on public.keepa_snapshots to showcase_owner;
set local role showcase_owner;
set local search_path = showcase_private, pg_catalog;

create table showcase_categories (
  id bigint generated always as identity primary key,
  code text not null unique, name text not null,
  root_slot smallint unique check (root_slot between 1 and 7),
  parent_id bigint references showcase_categories,
  enabled boolean not null default true, display_order smallint not null,
  min_avg90_cents integer check (min_avg90_cents>=0), initial_min_avg90_cents integer check (initial_min_avg90_cents>=0),
  published_limit smallint check (published_limit between 0 and 5),
  reserve_limit smallint check (reserve_limit between 0 and 5),
  opportunity_limit smallint check (opportunity_limit between 0 and 5),
  prefer_diversification boolean, rev bigint not null default 1,
  unique (id,root_slot), unique (id,parent_id),
  check (id is distinct from parent_id),
  check ((parent_id is null and root_slot is not null and min_avg90_cents is not null
     and initial_min_avg90_cents is not null and published_limit is not null
     and reserve_limit is not null and opportunity_limit is not null) or
    (parent_id is not null and root_slot is null))
);
create index showcase_categories_parent_idx on showcase_categories(parent_id);
create table showcase_brands (
  id bigint generated always as identity primary key,
  code text not null unique, name text not null,
  normalized_name text not null unique check (normalized_name=lower(btrim(normalized_name)) and normalized_name<>''),
  aliases text[] not null default '{}', enabled boolean not null default true,
  rev bigint not null default 1
);
create table showcase_category_brands (
  category_id bigint references showcase_categories, brand_id bigint references showcase_brands,
  priority text not null check (priority in ('high','normal','reduced')),
  enabled boolean not null default true, rev bigint not null default 1,
  primary key(category_id,brand_id)
);
create index showcase_category_brands_brand_idx on showcase_category_brands(brand_id);
create table showcase_settings (
  id smallint primary key check (id=1), config_version bigint not null default 1,
  publication_state text not null default 'off' check (publication_state in ('off','on')),
  worker_state text not null default 'off' check (worker_state in ('off','on')),
  published_sec integer not null default 259200 check (published_sec>0),
  reserve_sec integer not null default 259200 check (reserve_sec>0),
  opportunity_sec integer not null default 86400 check (opportunity_sec>0),
  top_sec integer not null default 86400 check (top_sec>0),
  grace_sec integer not null default 86400 check (grace_sec>=0),
  refresh_sec integer not null default 3600 check (refresh_sec>0),
  day_validity_sec integer not null default 5400 check (day_validity_sec between 1 and 5400),
  review_times time[] not null default array['06:00'::time,'12:00'::time,'18:00'::time],
  timezone text not null default 'Europe/Rome' check (timezone='Europe/Rome'),
  vacation_started_at timestamptz, paused_total_sec bigint not null default 0 check (paused_total_sec>=0)
);
create table showcase_identities (
  id bigint generated always as identity primary key,
  marketplace text not null default 'amazon-it' check (marketplace='amazon-it'),
  asin text not null check (asin ~ '^[A-Z0-9]{10}$'),
  amazon_domain smallint not null default 8 check (amazon_domain=8),
  family_key uuid, family_status text not null check (family_status in ('uncertain','verified')),
  redirect_status text not null check (redirect_status in ('clear','unknown','editor_verified','redirect')),
  brand_id bigint references showcase_brands, category_id bigint references showcase_categories,
  subcategory_id bigint, commercial_rev bigint not null default 1 check (commercial_rev>0),
  identity_payload jsonb not null check (jsonb_typeof(identity_payload)='object'),
  source_provider text not null, acquisition_key text not null,
  source_observed_at timestamptz not null, updated_at timestamptz not null default now(),
  unique(marketplace,asin),
  foreign key(asin,amazon_domain) references public.products(asin,amazon_domain),
  foreign key(subcategory_id,category_id) references showcase_categories(id,parent_id),
  check ((family_status='verified')=(family_key is not null)),
  check (subcategory_id is null or category_id is not null)
);
create index showcase_identities_family_idx on showcase_identities(family_key);
create index showcase_identities_source_idx on showcase_identities(source_provider,acquisition_key);
create table showcase_evaluations (
  id bigint generated always as identity primary key, identity_id bigint not null references showcase_identities,
  commercial_rev bigint not null check (commercial_rev>0), acquisition_key text not null,
  provider text not null, license_version text not null,
  snapshot_id bigint references public.keepa_snapshots on delete set null,
  category_id bigint references showcase_categories, subcategory_id bigint, brand_id bigint references showcase_brands,
  origin text not null, evaluation_key text not null unique,
  observed_at timestamptz not null, acquired_at timestamptz not null, knowledge_cutoff_at timestamptz not null,
  evaluated_at timestamptz not null default now(), valid_until timestamptz,
  price_cents integer check (price_cents>=0), shipping_cents integer check (shipping_cents>=0),
  total_cents integer check (total_cents=price_cents::bigint+shipping_cents and total_cents>=0),
  avg90_cents integer check (avg90_cents>=0), min90_cents integer check (min90_cents>=0),
  previous_min_cents integer check (previous_min_cents>0), minimum_avg90_cents integer check (minimum_avg90_cents>=0),
  target_cents integer check (target_cents>=0), saving_cents integer check (saving_cents>0),
  score smallint check (score between 0 and 100), advice_code text,
  result text not null check (result in ('eligible','rejected','unavailable','uncertain')),
  record_class text check (record_class in ('absolute','365','180','90')),
  reason_codes text[] not null default '{}', anomalies text[] not null default '{}',
  valid90_seconds bigint not null check (valid90_seconds between 0 and 7776000),
  rules_version text not null, algorithm_version text not null, config_version bigint not null,
  manifest jsonb not null check (jsonb_typeof(manifest)='object'),
  unique(id,identity_id),
  foreign key(subcategory_id,category_id) references showcase_categories(id,parent_id),
  check (subcategory_id is null or category_id is not null),
  check (observed_at<=acquired_at and acquired_at<=knowledge_cutoff_at and knowledge_cutoff_at<=evaluated_at),
  check (saving_cents is null or (target_cents is not null and total_cents>target_cents and saving_cents=total_cents-target_cents) is true),
  check (result<>'eligible' or (record_class is not null and previous_min_cents>0 and
    price_cents is not null and shipping_cents is not null and total_cents>0 and
    total_cents::bigint*100<=previous_min_cents::bigint*97 and valid90_seconds>=5443200 and
    avg90_cents>=minimum_avg90_cents and valid_until>evaluated_at and
    valid_until<=observed_at+interval '90 minutes') is true)
);
create index showcase_evaluations_identity_time_idx on showcase_evaluations(identity_id,evaluated_at desc);
create index showcase_evaluations_snapshot_idx on showcase_evaluations(snapshot_id);
create index showcase_evaluations_retention_idx on showcase_evaluations(result,evaluated_at);
create table showcase_evidence_chunks (
  id bigint generated always as identity primary key, identity_id bigint not null references showcase_identities,
  provider text not null, metric text not null check (metric='buy_box_eur'),
  license_version text not null, encoding_version text not null,
  segment_start timestamptz not null, segment_end timestamptz not null,
  evidence bytea not null, digest bytea generated always as (sha256(evidence)) stored,
  point_count integer not null check (point_count>0),
  created_at timestamptz not null default now(),
  check (segment_start<segment_end and octet_length(evidence)>0),
  unique(identity_id,provider,metric,license_version,encoding_version,segment_start,segment_end,digest)
);
create index showcase_evidence_provider_idx on showcase_evidence_chunks(provider);
create table showcase_evaluation_evidence (
  evaluation_id bigint references showcase_evaluations on delete cascade, ordinal integer check (ordinal>0),
  chunk_id bigint not null references showcase_evidence_chunks,
  use_code text not null check (use_code in ('history','episode_boundary','coverage')),
  clip_start timestamptz not null, clip_end timestamptz not null,
  primary key(evaluation_id,ordinal), check (clip_start<clip_end)
);
create index showcase_evaluation_evidence_chunk_idx on showcase_evaluation_evidence(chunk_id);
create table showcase_offers (
  id bigint generated always as identity primary key, identity_id bigint not null references showcase_identities,
  opening_evaluation_id bigint not null, latest_evaluation_id bigint not null,
  started_at timestamptz not null, last_checked_at timestamptz not null,
  status text not null check (status in ('open','suspended','closed')),
  closed_at timestamptz, close_reason text, rev bigint not null default 1,
  unique(id,identity_id),
  foreign key(opening_evaluation_id,identity_id) references showcase_evaluations(id,identity_id),
  foreign key(latest_evaluation_id,identity_id) references showcase_evaluations(id,identity_id),
  check ((status='closed')=(closed_at is not null)), check (last_checked_at>=started_at)
);
create unique index showcase_offers_open_uidx on showcase_offers(identity_id) where closed_at is null;
create index showcase_offers_opening_idx on showcase_offers(opening_evaluation_id);
create index showcase_offers_latest_idx on showcase_offers(latest_evaluation_id);
create index showcase_offers_closed_idx on showcase_offers(closed_at);
create table showcase_members (
  user_id uuid primary key,
  role text not null check (role in ('admin','editor','observer')),
  enabled boolean not null default false, rev bigint not null default 1,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (not enabled or role='admin')
);
create unique index showcase_members_one_enabled_uidx on showcase_members(role) where enabled;
create table showcase_admin_sessions (
  id uuid primary key default gen_random_uuid(), kind text not null check (kind in ('session','confirmation')),
  auth_session_id uuid not null, user_id uuid not null references showcase_members,
  parent_session_id uuid references showcase_admin_sessions on delete cascade,
  member_rev bigint not null, issued_at timestamptz not null,
  last_seen_at timestamptz not null, expires_at timestamptz not null,
  revoked_at timestamptz, consumed_at timestamptz,
  action_code text, resource_key text, expected_rev bigint, mfa_verified_at timestamptz,
  check (expires_at>issued_at and last_seen_at>=issued_at),
  check ((kind='session' and parent_session_id is null and action_code is null and
    resource_key is null and expected_rev is null and consumed_at is null) or
    (kind='confirmation' and parent_session_id is not null and action_code is not null and
     resource_key is not null and expected_rev is not null and mfa_verified_at is not null))
);
create unique index showcase_sessions_auth_uidx on showcase_admin_sessions(auth_session_id) where kind='session';
create index showcase_sessions_member_idx on showcase_admin_sessions(user_id,expires_at);
create index showcase_sessions_parent_idx on showcase_admin_sessions(parent_session_id);
create table showcase_positions (
  id bigint generated always as identity primary key,
  offer_id bigint not null unique, identity_id bigint not null unique,
  root_category_id bigint not null, root_slot smallint not null,
  brand_id bigint not null references showcase_brands, family_key uuid not null,
  section text not null check (section in ('published','reserve','opportunity')),
  slot smallint not null check (slot between 1 and 5), assigned_at timestamptz not null default now(),
  editorial_deadline bigint not null, grace_deadline bigint,
  approval_evaluation_id bigint, approved_commercial_rev bigint,
  approved_by uuid references showcase_members, publication_price_cents integer check (publication_price_cents>0),
  renewal_price_cents integer check (renewal_price_cents>0), renewed_at timestamptz,
  override_reason text, top_rank smallint unique check (top_rank between 1 and 5),
  top_deadline bigint, rev bigint not null default 1,
  foreign key(offer_id,identity_id) references showcase_offers(id,identity_id),
  foreign key(root_category_id,root_slot) references showcase_categories(id,root_slot),
  foreign key(approval_evaluation_id,identity_id) references showcase_evaluations(id,identity_id),
  unique(root_category_id,section,slot),
  check (grace_deadline is null or (section<>'opportunity' and grace_deadline>=editorial_deadline)),
  check ((top_rank is null)=(top_deadline is null)),
  check (top_rank is null or section='published'),
  check (section='opportunity' or (approval_evaluation_id is not null and approved_by is not null and approved_commercial_rev is not null)),
  check (section<>'published' or publication_price_cents is not null)
);
create unique index showcase_positions_published_family_uidx on showcase_positions(family_key) where section='published';
create index showcase_positions_brand_quota_idx on showcase_positions(root_category_id,brand_id) where section='published';
create index showcase_positions_approval_idx on showcase_positions(approval_evaluation_id);
create index showcase_positions_deadline_idx on showcase_positions(editorial_deadline);
create table showcase_exclusions (
  id bigint generated always as identity primary key,
  scope text not null check(scope in ('offer','identity','family')),
  identity_id bigint references showcase_identities, offer_id bigint,
  family_key uuid, excluded_price_cents integer check (excluded_price_cents>0),
  reason_code text not null, actor_id uuid not null references showcase_members,
  effective_at timestamptz not null default now(), ended_at timestamptz, rev bigint not null default 1,
  foreign key(offer_id,identity_id) references showcase_offers(id,identity_id),
  check (ended_at is null or ended_at>=effective_at),
  check ((scope='offer' and offer_id is not null and identity_id is not null and excluded_price_cents is not null and family_key is null) or
    (scope='identity' and identity_id is not null and offer_id is null and family_key is null and excluded_price_cents is null) or
    (scope='family' and family_key is not null and offer_id is null and identity_id is null and excluded_price_cents is null))
);
create unique index showcase_exclusions_offer_uidx on showcase_exclusions(offer_id) where scope='offer' and ended_at is null;
create unique index showcase_exclusions_identity_uidx on showcase_exclusions(identity_id) where scope='identity' and ended_at is null;
create unique index showcase_exclusions_family_uidx on showcase_exclusions(family_key) where scope='family' and ended_at is null;
create index showcase_exclusions_history_idx on showcase_exclusions(identity_id,offer_id);
create table showcase_events (
  id bigint generated always as identity primary key,
  event_key text not null unique, event_type text not null, actor_type text not null,
  entity_type text not null, entity_key text not null,
  actor_id uuid references showcase_members, evaluation_id bigint references showcase_evaluations,
  offer_id bigint references showcase_offers, category_id bigint references showcase_categories,
  previous_state jsonb, new_state jsonb, reason_code text, config_version bigint,
  occurred_at timestamptz not null default now()
);
create index showcase_events_time_idx on showcase_events(occurred_at);
create index showcase_events_context_idx on showcase_events(entity_type,entity_key,occurred_at);
create index showcase_events_evaluation_idx on showcase_events(evaluation_id);
create index showcase_events_offer_idx on showcase_events(offer_id);
create table showcase_operations (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('work','attempt','rollup')),
  logical_key text not null, operation_type text not null, trigger_type text not null check (trigger_type in ('manual','automatic')),
  provider text not null, status text not null check (status in ('queued','reserved','sending','settled','uncertain','released')),
  cost_status text not null check (cost_status in ('none','reserved','certain','uncertain','assumed')),
  attempt_no smallint check (attempt_no>0), provider_request_key text, dispatch_id uuid unique,
  identity_id bigint references showcase_identities on delete set null,
  offer_id bigint references showcase_offers on delete set null, category_id bigint references showcase_categories,
  priority smallint not null, scheduled_at timestamptz, reservation_until timestamptz, dispatched_at timestamptz,
  completed_at timestamptz, telemetry_at timestamptz, budget_day date,
  reserved_tokens integer check (reserved_tokens>=0), actual_tokens integer check (actual_tokens>=0),
  accounted_tokens integer check (accounted_tokens>=0),
  lease_generation bigint not null check (lease_generation>0), rev bigint not null default 1,
  error_code text, rollup_counts jsonb,
  created_at timestamptz not null default now(),
  check ((kind='attempt')=(attempt_no is not null)),
  check ((kind='attempt')=(reserved_tokens is not null)),
  check ((kind='rollup')=(rollup_counts is not null)),
  check (kind<>'attempt' or budget_day is not null),
  check (dispatched_at is null or (dispatch_id is not null and budget_day=(dispatched_at at time zone 'Europe/Rome')::date))
);
create unique index showcase_operations_attempt_uidx on showcase_operations(provider,logical_key,attempt_no) where kind='attempt';
create unique index showcase_operations_open_uidx on showcase_operations(provider,logical_key) where kind='attempt' and status in ('reserved','sending','uncertain');
create unique index showcase_operations_request_uidx on showcase_operations(provider,provider_request_key) where provider_request_key is not null;
create unique index showcase_operations_logical_uidx on showcase_operations(provider,kind,logical_key) where kind<>'attempt';
create index showcase_operations_budget_idx on showcase_operations(provider,budget_day,status);
create index showcase_operations_queue_idx on showcase_operations(priority,scheduled_at) where status='queued';
create index showcase_operations_identity_idx on showcase_operations(identity_id);
create index showcase_operations_offer_idx on showcase_operations(offer_id);
create table showcase_notifications (
  id bigint generated always as identity primary key, deduplication_key text not null,
  type text not null, severity text not null check (severity in ('info','warning','critical')),
  category_id bigint references showcase_categories, identity_id bigint references showcase_identities on delete set null,
  offer_id bigint references showcase_offers on delete set null, operation_id bigint references showcase_operations on delete set null,
  first_seen_at timestamptz not null default now(), last_seen_at timestamptz not null default now(),
  occurrences integer not null default 1 check (occurrences>0),
  acknowledged_at timestamptz, resolved_at timestamptz,
  acknowledged_by uuid references showcase_members, resolved_by uuid references showcase_members,
  rev bigint not null default 1
);
create unique index showcase_notifications_open_uidx on showcase_notifications(deduplication_key) where resolved_at is null;
create index showcase_notifications_open_idx on showcase_notifications(severity,last_seen_at) where resolved_at is null;
create index showcase_notifications_operation_idx on showcase_notifications(operation_id);
create index showcase_notifications_identity_idx on showcase_notifications(identity_id);
create index showcase_notifications_offer_idx on showcase_notifications(offer_id);

insert into showcase_categories(code,name,root_slot,display_order,min_avg90_cents,initial_min_avg90_cents,published_limit,reserve_limit,opportunity_limit,prefer_diversification)
select code,name,slot,slot,minimum,minimum,5,5,5,slot<>1
from (values
 ('smartphone','Smartphone',1,30000),
 ('gaming-informatica','Gaming & Informatica',2,5000),
 ('audio-wearable','Audio & Wearable',3,5000),
 ('beauty-cura-persona','Beauty & Cura persona',4,5000),
 ('pet-cura-animale','Pet & Cura animale',5,5000),
 ('casa-elettrodomestici','Casa & Elettrodomestici',6,30000),
 ('smart-tv-home-cinema','Smart TV & Home Cinema',7,30000)
) v(code,name,slot,minimum);
insert into showcase_settings(id) values(1);

do $$
declare table_name text;
begin
  for table_name in select tablename from pg_tables where schemaname='showcase_private' and tablename like 'showcase\_%' escape '\' loop
    execute format('alter table showcase_private.%I enable row level security',table_name);
    execute format('revoke all on showcase_private.%I from public, anon, authenticated, service_role',table_name);
  end loop;
end
$$;
set local role postgres;
-- Supabase grants postgres USAGE on auth without grant option.
-- The migration role can attach this FK without opening auth to runtime roles.
alter table showcase_private.showcase_members
  add constraint showcase_members_auth_user_fk foreign key(user_id) references auth.users(id);
commit;
