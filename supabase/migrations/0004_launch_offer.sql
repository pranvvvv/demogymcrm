-- Launch offer: the first 30 new accounts get 3 months free. Run after 0003. Adds only; accounts that exist are not touched.
-- To change it later: update public.launch_offer set spots = 50; (or months = 6)

create table if not exists public.launch_offer (
  id      boolean primary key default true check (id), -- one row only
  active  boolean not null default true,               -- the switch in the admin dashboard
  spots   integer not null default 30 check (spots >= 0),
  months  integer not null default 3 check (months between 1 and 36),
  taken   integer not null default 0                   -- deleting an account does not give its place back
);
insert into public.launch_offer default values on conflict do nothing;

alter table public.launch_offer enable row level security;
revoke all on public.launch_offer from anon, authenticated;
grant all on public.launch_offer to service_role;

-- Runs once for each new account. The update locks the row, so two people signing up together cannot share the last place.
create or replace function public.take_launch_offer() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_months integer;
begin
  update public.launch_offer set taken = taken + 1 where active and taken < spots returning months into v_months;
  if found then
    update public.subscriptions set free_until = now() + make_interval(months => v_months) where user_id = new.user_id;
  end if;
  return null;
end $$;
revoke execute on function public.take_launch_offer() from public, anon, authenticated;

drop trigger if exists subscriptions_launch_offer on public.subscriptions;
create trigger subscriptions_launch_offer after insert on public.subscriptions for each row execute function public.take_launch_offer();
