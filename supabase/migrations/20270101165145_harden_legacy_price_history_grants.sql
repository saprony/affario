-- Production legacy objects are intentionally absent from the V1 bootstrap.
begin;

do $$
begin
  if to_regclass('public.price_history') is null
     and to_regclass('public.price_history_id_seq') is null then
    return;
  end if;

  if to_regclass('public.price_history') is null
     or to_regclass('public.price_history_id_seq') is null then
    raise exception 'Incomplete legacy price history schema';
  end if;

  revoke all privileges on table public.price_history from anon, authenticated;
  revoke all privileges on sequence public.price_history_id_seq from anon, authenticated;
end;
$$;

commit;
