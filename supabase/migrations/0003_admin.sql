-- Admin dashboard: free days, pausing an account, payments taken by hand, how often the app is used, and what the admin did.
-- Still nothing about gym members. Run after 0002. Adds only; nothing that exists is changed or lost.

alter table public.profiles add column if not exists last_seen_at timestamptz;
alter table public.profiles add column if not exists admin_note text not null default '';
-- New name or number from the admin. The Worker writes it to the owner's sheet the next time they open the app.
alter table public.profiles add column if not exists pending_edit jsonb;

alter table public.subscriptions add column if not exists free_until timestamptz; -- free days given by the admin
alter table public.subscriptions add column if not exists blocked_at timestamptz; -- paused by the admin

-- What each payment covers, so monthly revenue can be worked out for any date.
alter table public.payments add column if not exists period_start timestamptz;
alter table public.payments add column if not exists period_end timestamptz;
alter table public.payments add column if not exists note text not null default '';
-- A deleted account leaves its payments behind without a name, so the totals stay right.
alter table public.payments alter column user_id drop not null;
alter table public.payments drop constraint if exists payments_user_id_fkey;
alter table public.payments add constraint payments_user_id_fkey foreign key (user_id) references public.profiles (id) on delete set null;

create table if not exists public.usage_days (
  user_id  uuid not null references public.profiles (id) on delete cascade,
  day      date not null, -- India time
  opens    integer not null default 0,
  saves    integer not null default 0,
  primary key (user_id, day)
);
create index if not exists usage_days_day_idx on public.usage_days (day);

create table if not exists public.admin_log (
  id       bigint generated always as identity primary key,
  at       timestamptz not null default now(),
  admin    text not null,
  action   text not null,
  user_id  uuid, -- no link on purpose: the line stays after the account is deleted
  detail   text not null default ''
);

create table if not exists public.app_errors (
  id       bigint generated always as identity primary key,
  at       timestamptz not null default now(),
  place    text not null,
  message  text not null default '',
  user_id  uuid
);
create index if not exists app_errors_at_idx on public.app_errors (at);

alter table public.usage_days enable row level security;
alter table public.admin_log  enable row level security;
alter table public.app_errors enable row level security;
revoke all on public.usage_days, public.admin_log, public.app_errors from anon, authenticated;
grant all on public.usage_days, public.admin_log, public.app_errors to service_role;

create or replace function public.log_use(p_user uuid, p_day date, p_opens integer, p_saves integer) returns void
language sql set search_path = '' as $$
  insert into public.usage_days as u (user_id, day, opens, saves) values (p_user, p_day, p_opens, p_saves)
    on conflict (user_id, day) do update set opens = u.opens + excluded.opens, saves = u.saves + excluded.saves;
  update public.profiles set last_seen_at = now() where id = p_user;
$$;

-- Kept for 30 days.
create or replace function public.log_error(p_place text, p_message text, p_user uuid) returns void
language sql set search_path = '' as $$
  delete from public.app_errors where at < now() - interval '30 days';
  insert into public.app_errors (place, message, user_id) values (p_place, p_message, p_user);
$$;

-- A payment and the plan it opens, together or not at all. A new period starts when the current one ends.
-- p_ref names the payment: the same one sent twice is saved once.
create or replace function public.add_payment(p_user uuid, p_plan text, p_months integer, p_amount_paise integer, p_provider text, p_ref text, p_note text) returns timestamptz
language plpgsql set search_path = '' as $$
declare
  v_from timestamptz;
  v_to timestamptz;
begin
  select greatest(now(), coalesce(paid_until, now())) into v_from from public.subscriptions where user_id = p_user for update;
  if not found then raise exception 'no such account'; end if;
  v_to := v_from + make_interval(months => p_months);
  insert into public.payments (user_id, provider, provider_payment_id, plan, amount_paise, status, period_start, period_end, note)
    values (p_user, p_provider, p_ref, p_plan, p_amount_paise, 'paid', v_from, v_to, p_note)
    on conflict (provider_payment_id) do nothing;
  if found then
    update public.subscriptions set plan = p_plan, paid_until = v_to, updated_at = now() where user_id = p_user;
  end if;
  return (select paid_until from public.subscriptions where user_id = p_user);
end $$;

-- Takes back the newest payment of an account. Older ones cannot be undone while a newer one stands.
create or replace function public.undo_payment(p_user uuid, p_id bigint) returns boolean
language plpgsql set search_path = '' as $$
declare
  v_last public.payments%rowtype;
begin
  perform 1 from public.subscriptions where user_id = p_user for update;
  select * into v_last from public.payments where user_id = p_user and status = 'paid' order by period_end desc nulls last, id desc limit 1;
  if not found or v_last.id <> p_id then return false; end if;
  update public.payments set status = 'undone' where id = p_id;
  select * into v_last from public.payments where user_id = p_user and status = 'paid' order by period_end desc nulls last, id desc limit 1;
  update public.subscriptions set plan = v_last.plan, paid_until = v_last.period_end, updated_at = now() where user_id = p_user;
  return true;
end $$;

-- Everything the admin dashboard shows, in one answer. Google keys and sheet addresses are left out.
create or replace function public.admin_data(p_today date) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'users', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'email', p.email, 'name', p.name, 'gym', p.gym_name, 'whatsapp', p.whatsapp, 'kind', p.kind,
        'joined', p.created_at, 'seen', p.last_seen_at, 'note', p.admin_note, 'pending', p.pending_edit,
        'sheet', g.spreadsheet_id is not null, 'google', g.refresh_token_enc is not null,
        'trial_ends_at', s.trial_ends_at, 'free_until', s.free_until, 'paid_until', s.paid_until, 'plan', s.plan, 'blocked_at', s.blocked_at,
        'days', coalesce(u.days, 0), 'opens', coalesce(u.opens, 0), 'saves', coalesce(u.saves, 0)) order by p.created_at desc)
      from public.profiles p
      left join public.subscriptions s on s.user_id = p.id
      left join public.google_connections g on g.user_id = p.id
      left join (select user_id, count(*) as days, sum(opens) as opens, sum(saves) as saves from public.usage_days
                 where day > p_today - 30 group by user_id) u on u.user_id = p.id), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'user', user_id, 'plan', plan, 'paise', amount_paise, 'status', status,
        'via', provider, 'note', note, 'at', created_at, 'from', period_start, 'to', period_end) order by id desc) from public.payments), '[]'::jsonb),
    'usage', coalesce((select jsonb_agg(d order by d.day) from (select day, count(*) as active, sum(opens) as opens, sum(saves) as saves
        from public.usage_days where day > p_today - 30 group by day) d), '[]'::jsonb),
    'log', coalesce((select jsonb_agg(l) from (select at, action, user_id as "user", detail from public.admin_log order by id desc limit 100) l), '[]'::jsonb),
    'errors', coalesce((select jsonb_agg(e) from (select at, place, message, user_id as "user" from public.app_errors order by id desc limit 50) e), '[]'::jsonb),
    'errorsDay', (select count(*) from public.app_errors where at > now() - interval '24 hours'));
$$;

-- Supabase lets everyone call new functions by default. Only the Worker may.
revoke execute on function public.log_use(uuid, date, integer, integer), public.log_error(text, text, uuid),
  public.add_payment(uuid, text, integer, integer, text, text, text), public.undo_payment(uuid, bigint), public.admin_data(date) from public, anon, authenticated;
grant execute on function public.log_use(uuid, date, integer, integer), public.log_error(text, text, uuid),
  public.add_payment(uuid, text, integer, integer, text, text, text), public.undo_payment(uuid, bigint), public.admin_data(date) to service_role;

-- Until the app has counted a first visit, the last sign-in is the best answer.
update public.profiles p set last_seen_at = u.last_sign_in_at from auth.users u where u.id = p.id and p.last_seen_at is null;
