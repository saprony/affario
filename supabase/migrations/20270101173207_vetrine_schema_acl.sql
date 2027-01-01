begin;
create schema if not exists showcase_private authorization showcase_owner;
do $$
declare creator text;
begin
  if (select nspowner from pg_namespace where nspname='showcase_private') <> 'showcase_owner'::regrole then
    raise exception 'Unexpected showcase_private owner';
  end if;
  foreach creator in array array['showcase_owner','showcase_admin_rpc','showcase_worker_rpc','showcase_reader_rpc','showcase_maintenance_rpc'] loop
    execute format('alter default privileges for role %I revoke execute on functions from public',creator);
    execute format('alter default privileges for role %I in schema showcase_private revoke all on tables from public, anon, authenticated, service_role',creator);
    execute format('alter default privileges for role %I in schema showcase_private revoke all on sequences from public, anon, authenticated, service_role',creator);
    execute format('alter default privileges for role %I in schema showcase_private revoke all on functions from public, anon, authenticated, service_role',creator);
  end loop;
end
$$;
revoke all on schema showcase_private from public, anon, authenticated, service_role;
grant usage on schema showcase_private to showcase_admin, showcase_worker, showcase_reader, showcase_maintenance,
  showcase_admin_rpc, showcase_worker_rpc, showcase_reader_rpc, showcase_maintenance_rpc;
commit;
