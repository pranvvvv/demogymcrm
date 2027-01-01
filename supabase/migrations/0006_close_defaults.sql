-- Tighter defaults. Nothing that exists opens or closes for the app itself: only the Worker's secret key reads these tables.
-- Run any time after 0005.

-- Supabase's own helper that turns row level security on for new tables. It still runs by itself; nobody needs to call it.
do $$ begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end $$;

-- Supabase gives the public keys rights on every new table, counter and function. New ones now start closed.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from anon, authenticated;
alter default privileges revoke execute on functions from public;
