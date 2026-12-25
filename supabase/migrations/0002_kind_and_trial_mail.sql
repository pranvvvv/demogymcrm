-- Gyms and trainers pay different prices, the 6-month plan became a 3-month one,
-- and trial emails are sent once each. Run after 0001.

alter table public.profiles add column if not exists kind text not null default 'gym' check (kind in ('gym', 'trainer'));

-- The last trial email sent: 'soon' two days before the end, 'ended' once it is over.
alter table public.subscriptions add column if not exists trial_mail text check (trial_mail in ('soon', 'ended'));

alter table public.subscriptions drop constraint if exists subscriptions_plan_check;
alter table public.subscriptions add constraint subscriptions_plan_check check (plan in ('monthly', 'quarterly', 'yearly'));

create index if not exists subscriptions_trial_idx on public.subscriptions (trial_ends_at) where paid_until is null;
