begin;
do $$
declare role_name text;
begin
  foreach role_name in array array['showcase_owner','showcase_admin_rpc','showcase_worker_rpc','showcase_reader_rpc','showcase_maintenance_rpc','showcase_admin','showcase_worker','showcase_reader','showcase_maintenance'] loop
    if not exists (select from pg_roles where rolname=role_name) then
      execute format('create role %I nologin noinherit nosuperuser nocreatedb nocreaterole nobypassrls noreplication',role_name);
    end if;
    if exists (select from pg_roles where rolname=role_name and
        (rolsuper or rolcreaterole or rolcreatedb or rolbypassrls or rolreplication or
         (rolname in ('showcase_owner','showcase_admin_rpc','showcase_worker_rpc','showcase_reader_rpc','showcase_maintenance_rpc') and rolcanlogin))) then
      raise exception 'Unexpected privileges for %',role_name;
    end if;
  end loop;
end
$$;
grant showcase_owner, showcase_admin_rpc, showcase_worker_rpc, showcase_reader_rpc, showcase_maintenance_rpc to postgres;
commit;
