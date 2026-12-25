-- Gym CRM SaaS: customer accounts only. Gym members are never stored here;
-- they stay in each customer's own Google Sheet.
-- Run once in Supabase: SQL Editor > New query > paste > Run.

create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text not null,
  name        text not null default '',
  gym_name    text not null default '',
  whatsapp    text not null default '',
  created_at  timestamptz not null default now()
);

create table if not exists public.google_connections (
  user_id            uuid primary key references public.profiles (id) on delete cascade,
  refresh_token_enc  text,                       -- AES-GCM, only the Worker can decrypt it
  spreadsheet_id     text,
  report_hour        smallint not null default 7 check (report_hour between 0 and 23),
  last_report_date   date,
  updated_at         timestamptz not null default now()
);

create table if not exists public.subscriptions (
  user_id        uuid primary key references public.profiles (id) on delete cascade,
  trial_ends_at  timestamptz not null default now() + interval '7 days',
  plan           text check (plan in ('monthly', 'half_yearly', 'yearly')),
  paid_until     timestamptz,
  updated_at     timestamptz not null default now()
);

-- Filled in when Razorpay is connected.
create table if not exists public.payments (
  id                   bigint generated always as identity primary key,
  user_id              uuid not null references public.profiles (id) on delete cascade,
  provider             text not null default 'razorpay',
  provider_payment_id  text not null unique,
  plan                 text not null,
  amount_paise         integer not null check (amount_paise >= 0),
  status               text not null,
  created_at           timestamptz not null default now()
);

create index if not exists payments_user_idx on public.payments (user_id);
create index if not exists google_connections_report_idx on public.google_connections (report_hour, last_report_date);

-- Only the Worker (secret key) may touch these tables. With row level security on and
-- no policies, the public keys can read and write nothing.
alter table public.profiles           enable row level security;
alter table public.google_connections enable row level security;
alter table public.subscriptions      enable row level security;
alter table public.payments           enable row level security;

revoke all on public.profiles, public.google_connections, public.subscriptions, public.payments from anon, authenticated;
grant all on public.profiles, public.google_connections, public.subscriptions, public.payments to service_role;
