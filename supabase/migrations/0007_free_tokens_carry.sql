-- Free tokens left over come along, once.
--
-- Someone on Free with 2 tokens left who moves to Free Plus+ starts with 7,
-- not 5. It happens the first time an account moves from Free to a paid plan
-- and never again, so cancelling and coming back cannot be used to collect
-- more. Nothing else about tokens changes: every renewal still sets them to
-- what the plan gives, so what came along lasts until then.
--
-- Safe to run again: every statement is written to be idempotent.

-- When the free tokens came along, or null for an account that has never been
-- on a paid plan. Set on that first move even when there were none left.
alter table public.profiles
  add column if not exists free_tokens_carried_at timestamptz;

-- Accounts that have already made the move have had their turn.
update public.profiles
   set free_tokens_carried_at = now()
 where free_tokens_carried_at is null
   and (plan <> 'free' or stripe_subscription_id is not null or subscription_status is not null);

-- The function from 0002_launch.sql, where the four outcomes are explained.
-- The only difference is in 'start'.
create or replace function public.apply_subscription(
  p_user                 uuid,
  p_plan                 text,
  p_customer             text,
  p_subscription         text,
  p_status               text,
  p_period_end           timestamptz,
  p_cancel_at_period_end boolean,
  p_cycle                boolean
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old_plan text;
  v_old_sub  text;
  v_tokens   integer;
  v_carried  timestamptz;
  v_new      integer;
  v_old      integer;
  v_did      text;
begin
  perform public.assert_service();

  select monthly_tokens into v_new from public.plans where id = p_plan;
  if v_new is null then
    raise exception 'unknown plan %', p_plan using errcode = 'P0005';
  end if;

  select plan, tokens, stripe_subscription_id, free_tokens_carried_at
    into v_old_plan, v_tokens, v_old_sub, v_carried
    from public.profiles where id = p_user for update;
  if not found then
    raise exception 'no profile' using errcode = 'P0002';
  end if;
  select coalesce((select monthly_tokens from public.plans where id = v_old_plan), 0) into v_old;

  if v_old_sub is distinct from p_subscription then
    v_did := 'start';
    if v_old_plan = 'free' and v_carried is null then
      v_tokens := v_new + v_tokens;
    else
      v_tokens := v_new;
    end if;
    v_carried := coalesce(v_carried, now());
  elsif coalesce(p_cycle, false) then
    v_did := 'cycle';
    v_tokens := v_new;
  elsif v_old_plan is distinct from p_plan then
    v_did := 'change';
    v_tokens := greatest(0, v_tokens + v_new - v_old);
  else
    v_did := 'sync';
  end if;

  update public.profiles
     set plan                   = p_plan,
         tokens                 = v_tokens,
         free_tokens_carried_at = v_carried,
         stripe_customer_id     = coalesce(p_customer, stripe_customer_id),
         stripe_subscription_id = p_subscription,
         subscription_status    = p_status,
         current_period_end     = p_period_end,
         cancel_at_period_end   = coalesce(p_cancel_at_period_end, false),
         updated_at             = now()
   where id = p_user;

  return v_did;
end;
$$;

revoke all on function public.apply_subscription(uuid, text, text, text, text, timestamptz, boolean, boolean)
  from public, anon, authenticated;
grant execute on function public.apply_subscription(uuid, text, text, text, text, timestamptz, boolean, boolean)
  to service_role;
