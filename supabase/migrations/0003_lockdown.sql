-- Lockdown: what a signed in customer could do to their own account and no
-- longer can.
--
-- Apply this AFTER the pipeline and website that go with 0002_launch.sql are
-- live. The website before that deploy still calls the two token functions
-- removed here and still writes the plan column, so running this first would
-- break uploads for the minutes in between.
--
-- Safe to run again.

-- A customer could set their own plan, which meant Business for nothing.
-- From here the plan is written only by apply_subscription and
-- end_subscription, which only the Stripe webhook can call.
revoke update on public.profiles from authenticated;
grant update (full_name) on public.profiles to authenticated;

-- refund_token added one to the caller's balance with no check at all, so
-- any signed in customer could call it in a loop. Tokens are now spent by
-- reserve_job and returned by fail_job, both server only, and a job returns
-- its token at most once.
drop function if exists public.refund_token();
drop function if exists public.spend_token();

-- While the product was a demo, anyone could put themselves on any plan from
-- the billing page. Those accounts never paid, and from here a paid plan
-- means hi res downloads and a monthly refill that somebody has to pay for.
-- So an account on a paid plan with no Stripe subscription behind it goes
-- back to Free, keeping its tokens up to what Free allows.
--
-- Running this file again would do the same to an account given a paid plan
-- by hand as a favour. If that is ever wanted, leave this statement out.
update public.profiles
   set plan       = 'free',
       tokens     = least(tokens, 3),
       updated_at = now()
 where plan <> 'free'
   and stripe_subscription_id is null;

-- A plan value must be one the server knows. Added last so it cannot fail on
-- a row written by the old demo control while that control still existed.
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'profiles_plan_fkey'
  ) then
    alter table public.profiles
      add constraint profiles_plan_fkey
      foreign key (plan) references public.plans (id);
  end if;
end;
$$;
