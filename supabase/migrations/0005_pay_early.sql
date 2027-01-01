-- Paying before the free trial or free months end must not cost the days that are left:
-- the paid period now starts after them. Run after 0004. Nothing else about add_payment changes.

create or replace function public.add_payment(p_user uuid, p_plan text, p_months integer, p_amount_paise integer, p_provider text, p_ref text, p_note text) returns timestamptz
language plpgsql set search_path = '' as $$
declare
  v_from timestamptz;
  v_to timestamptz;
begin
  -- greatest() skips empty dates.
  select greatest(now(), paid_until, trial_ends_at, free_until) into v_from from public.subscriptions where user_id = p_user for update;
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
