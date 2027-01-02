-- GymOS outside India: each gym's own clock, the owner's country, and payments in more than one currency. Run after 0006, before the new app version.
-- Adds only. The version of the app from before this keeps working with it.

alter table public.google_connections add column if not exists zone text not null default 'Asia/Kolkata';
-- Two letters, such as GB. Empty when nobody has said yet. Decides which prices an owner sees.
alter table public.profiles add column if not exists country text not null default '';
-- amount_paise holds the smallest coin of this currency: paise, pence or cents.
alter table public.payments add column if not exists currency text not null default 'INR';

-- A name the database does not know must not stop everybody's mornings, so it falls back to India.
create or replace function public.local_time(p_at timestamptz, p_zone text) returns timestamp
language plpgsql stable set search_path = '' as $$
begin
  return p_at at time zone p_zone;
exception when others then
  return p_at at time zone 'Asia/Kolkata';
end $$;

-- Gyms whose morning is here, each by its own clock, and which day it is there. Looks back two hours so a failed one is tried again, then dropped.
create or replace function public.due_reports(p_now timestamptz, p_limit integer) returns table (user_id uuid, day date)
language sql stable set search_path = '' as $$
  select g.user_id, t.here::date
  from public.google_connections g
  cross join lateral (select public.local_time(p_now, g.zone) as here) t
  where g.spreadsheet_id is not null and g.refresh_token_enc is not null
    and extract(hour from t.here) between g.report_hour and g.report_hour + 2
    and (g.last_report_date is null or g.last_report_date < t.here::date)
  order by g.updated_at asc
  limit p_limit;
$$;

-- The same as before, with the currency. The old version of the app does not send one, and that means rupees.
drop function if exists public.add_payment(uuid, text, integer, integer, text, text, text);
create or replace function public.add_payment(p_user uuid, p_plan text, p_months integer, p_amount_paise integer, p_provider text, p_ref text, p_note text, p_currency text default 'INR') returns timestamptz
language plpgsql set search_path = '' as $$
declare
  v_from timestamptz;
  v_to timestamptz;
begin
  -- greatest() skips empty dates.
  select greatest(now(), paid_until, trial_ends_at, free_until) into v_from from public.subscriptions where user_id = p_user for update;
  if not found then raise exception 'no such account'; end if;
  v_to := v_from + make_interval(months => p_months);
  insert into public.payments (user_id, provider, provider_payment_id, plan, amount_paise, status, period_start, period_end, note, currency)
    values (p_user, p_provider, p_ref, p_plan, p_amount_paise, 'paid', v_from, v_to, p_note, p_currency)
    on conflict (provider_payment_id) do nothing;
  if found then
    update public.subscriptions set plan = p_plan, paid_until = v_to, updated_at = now() where user_id = p_user;
  end if;
  return (select paid_until from public.subscriptions where user_id = p_user);
end $$;

-- The admin dashboard also gets the country and the currency.
create or replace function public.admin_data(p_today date) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'users', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'email', p.email, 'name', p.name, 'gym', p.gym_name, 'whatsapp', p.whatsapp, 'kind', p.kind, 'country', p.country,
        'joined', p.created_at, 'seen', p.last_seen_at, 'note', p.admin_note, 'pending', p.pending_edit,
        'sheet', g.spreadsheet_id is not null, 'google', g.refresh_token_enc is not null,
        'trial_ends_at', s.trial_ends_at, 'free_until', s.free_until, 'paid_until', s.paid_until, 'plan', s.plan, 'blocked_at', s.blocked_at,
        'days', coalesce(u.days, 0), 'opens', coalesce(u.opens, 0), 'saves', coalesce(u.saves, 0)) order by p.created_at desc)
      from public.profiles p
      left join public.subscriptions s on s.user_id = p.id
      left join public.google_connections g on g.user_id = p.id
      left join (select user_id, count(*) as days, sum(opens) as opens, sum(saves) as saves from public.usage_days
                 where day > p_today - 30 group by user_id) u on u.user_id = p.id), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'user', user_id, 'plan', plan, 'paise', amount_paise, 'currency', currency, 'status', status,
        'via', provider, 'note', note, 'at', created_at, 'from', period_start, 'to', period_end) order by id desc) from public.payments), '[]'::jsonb),
    'usage', coalesce((select jsonb_agg(d order by d.day) from (select day, count(*) as active, sum(opens) as opens, sum(saves) as saves
        from public.usage_days where day > p_today - 30 group by day) d), '[]'::jsonb),
    'log', coalesce((select jsonb_agg(l) from (select at, action, user_id as "user", detail from public.admin_log order by id desc limit 100) l), '[]'::jsonb),
    'errors', coalesce((select jsonb_agg(e) from (select at, place, message, user_id as "user" from public.app_errors order by id desc limit 50) e), '[]'::jsonb),
    'errorsDay', (select count(*) from public.app_errors where at > now() - interval '24 hours'));
$$;

revoke execute on function public.local_time(timestamptz, text), public.due_reports(timestamptz, integer),
  public.add_payment(uuid, text, integer, integer, text, text, text, text) from public, anon, authenticated;
grant execute on function public.local_time(timestamptz, text), public.due_reports(timestamptz, integer),
  public.add_payment(uuid, text, integer, integer, text, text, text, text) to service_role;
