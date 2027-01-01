-- AFFARIO-TEST only: minimal synthetic-test dependencies, never put this in the Production chain.
begin;
drop function if exists showcase_private.fixture_promote(integer,integer,numeric);
drop function if exists showcase_private.administer(bigint,text);
drop function if exists showcase_private.work(text);
drop function if exists showcase_private.project();
drop table if exists showcase_private.fixture_positions;
drop table if exists showcase_private.fixture_editor_gate;
drop table if exists showcase_private.fixture;
do $$
begin
  if exists(select from pg_roles where rolname='showcase_rpc_owner') then
    revoke all on schema showcase_private from showcase_rpc_owner;
  end if;
end
$$;
create table public.products (
  asin text primary key check (asin ~ '^[A-Z0-9]{10}$'),
  amazon_domain smallint not null check (amazon_domain>0),
  title text not null
);
create table public.keepa_snapshots (
  id bigint generated always as identity primary key,
  asin text not null references public.products(asin) on delete cascade,
  requested_at timestamptz not null, currency text not null default 'EUR',
  unique(asin,requested_at)
);
create table public.keepa_runtime_state (
  singleton boolean primary key check (singleton),
  observed_at timestamptz, tokens_left integer, refill_rate integer
);
alter table public.products enable row level security;
alter table public.keepa_snapshots enable row level security;
alter table public.keepa_runtime_state enable row level security;
revoke all on public.products,public.keepa_snapshots,public.keepa_runtime_state from public,anon,authenticated,service_role;
commit;
