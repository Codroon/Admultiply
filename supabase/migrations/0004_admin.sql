-- Admin: a history of every token that moves, a record of what staff did,
-- and the three things the admin pages can do to an account or a job.
--
-- Adds only. No function the pipeline or the website already calls is
-- changed, so it is safe to apply while both are running.
--
-- Safe to run again.

-- ============================================================ token history
-- One row per change to a balance, written by a trigger on profiles, so it
-- cannot be skipped by whatever made the change: the pipeline, the Stripe
-- webhook, the monthly renewal or a person in the admin. The balance itself
-- stays where it is, on the profile. This is the account of how it got there.
create table if not exists public.token_events (
  id         bigserial primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  delta      integer not null,
  balance    integer not null,
  reason     text not null check (reason in (
               'opening_balance', 'signup', 'monthly_grant', 'job_reserve',
               'job_refund', 'plan_change', 'admin_adjust')),
  job_id     text,
  -- The staff member, for changes made from the admin. Null otherwise.
  actor      uuid,
  note       text,
  created_at timestamptz not null default now()
);

create index if not exists token_events_user_idx on public.token_events (user_id, created_at desc);
create index if not exists token_events_created_idx on public.token_events (created_at desc);

-- Read by the admin pages on the server with the service key. Nobody else.
alter table public.token_events enable row level security;
revoke all on public.token_events from anon, authenticated;

-- ============================================================= staff record
-- What was done from the admin, by whom, to whom. Written by the functions
-- below and by the website's admin actions, never edited.
create table if not exists public.admin_actions (
  id          bigserial primary key,
  actor       uuid not null,
  action      text not null,
  target_user uuid,
  target_job  text,
  detail      jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);

create index if not exists admin_actions_created_idx on public.admin_actions (created_at desc);

alter table public.admin_actions enable row level security;
revoke all on public.admin_actions from anon, authenticated;

-- ================================================================ triggers
-- Why a balance changed. The admin functions below say so outright, through
-- a setting that lasts until the end of their transaction. Everything else
-- is recognised by what else changed in the same row, which is exact for the
-- writers this project has:
--
--   plan or subscription changed       apply_subscription start or change,
--                                      end_subscription
--   renewal date or period end moved   renew_tokens_if_due, a paid renewal
--   one fewer                          reserve_job, an upload starting
--   one more                           fail_job, a failed job's token back
create or replace function public.log_token_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reason text := nullif(current_setting('admultiply.reason', true), '');
  v_actor  text := nullif(current_setting('admultiply.actor', true), '');
begin
  if v_reason is null then
    v_reason := case
      when new.plan is distinct from old.plan
        or new.stripe_subscription_id is distinct from old.stripe_subscription_id
        then 'plan_change'
      when new.tokens_renew_at is distinct from old.tokens_renew_at
        or new.current_period_end is distinct from old.current_period_end
        then 'monthly_grant'
      when new.tokens < old.tokens then 'job_reserve'
      else 'job_refund'
    end;
  end if;

  insert into public.token_events (user_id, delta, balance, reason, job_id, actor, note)
  values (
    new.id,
    new.tokens - old.tokens,
    new.tokens,
    v_reason,
    nullif(current_setting('admultiply.job', true), ''),
    v_actor::uuid,
    nullif(current_setting('admultiply.note', true), '')
  );
  return new;
end;
$$;

create or replace function public.log_token_start()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.token_events (user_id, delta, balance, reason)
  values (new.id, new.tokens, new.tokens, 'signup');
  return new;
end;
$$;

drop trigger if exists profiles_token_change on public.profiles;
create trigger profiles_token_change
  after update of tokens on public.profiles
  for each row
  when (old.tokens is distinct from new.tokens)
  execute function public.log_token_change();

drop trigger if exists profiles_token_start on public.profiles;
create trigger profiles_token_start
  after insert on public.profiles
  for each row
  execute function public.log_token_start();

-- Where the history starts for accounts that existed before it did.
insert into public.token_events (user_id, delta, balance, reason, note)
select p.id, p.tokens, p.tokens, 'opening_balance', 'Balance when the history began'
  from public.profiles p
 where not exists (select 1 from public.token_events e where e.user_id = p.id);

-- ========================================================= admin functions
-- Server only, like the pipeline's: revoked from the browser roles below and
-- checking the caller themselves. The website calls them after it has
-- checked that the person asking is staff, and passes who that is.

-- Adds or takes away tokens. Never below zero. Returns the new balance.
create or replace function public.admin_adjust_tokens(
  p_user  uuid,
  p_delta integer,
  p_actor uuid,
  p_note  text
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_balance integer;
begin
  perform public.assert_service();
  if coalesce(p_delta, 0) = 0 then
    raise exception 'nothing to change' using errcode = '22023';
  end if;

  perform set_config('admultiply.reason', 'admin_adjust', true);
  perform set_config('admultiply.actor', p_actor::text, true);
  perform set_config('admultiply.note', coalesce(p_note, ''), true);

  update public.profiles
     set tokens = greatest(0, tokens + p_delta), updated_at = now()
   where id = p_user
  returning tokens into v_balance;
  if not found then
    raise exception 'no profile' using errcode = 'P0002';
  end if;

  insert into public.admin_actions (actor, action, target_user, detail)
  values (p_actor, 'adjust_tokens', p_user,
          jsonb_build_object('delta', p_delta, 'balance', v_balance, 'note', coalesce(p_note, '')));

  perform set_config('admultiply.reason', '', true);
  perform set_config('admultiply.actor', '', true);
  perform set_config('admultiply.note', '', true);
  return v_balance;
end;
$$;

-- Gives a job's token back, for a finished job the customer was not happy
-- with. At most once per job, the same flag fail_job uses, so a job can never
-- be refunded twice whichever of the two got there first. Returns the new
-- balance, or null when there was nothing to give back.
create or replace function public.admin_refund_job(p_job text, p_actor uuid, p_note text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user    uuid;
  v_balance integer;
begin
  perform public.assert_service();

  update public.jobs
     set token_refunded = true, updated_at = now()
   where id = p_job
     and not token_refunded
     and status in ('ready', 'failed')
  returning user_id into v_user;
  if v_user is null then
    return null;
  end if;

  perform set_config('admultiply.reason', 'job_refund', true);
  perform set_config('admultiply.actor', p_actor::text, true);
  perform set_config('admultiply.job', p_job, true);
  perform set_config('admultiply.note', coalesce(p_note, ''), true);

  update public.profiles
     set tokens = tokens + 1, updated_at = now()
   where id = v_user
  returning tokens into v_balance;

  insert into public.admin_actions (actor, action, target_user, target_job, detail)
  values (p_actor, 'refund_job', v_user, p_job,
          jsonb_build_object('balance', v_balance, 'note', coalesce(p_note, '')));

  perform set_config('admultiply.reason', '', true);
  perform set_config('admultiply.actor', '', true);
  perform set_config('admultiply.job', '', true);
  perform set_config('admultiply.note', '', true);
  return v_balance;
end;
$$;

-- Puts a failed job back in the line, at our cost: its token was returned
-- when it failed and is not taken again, and if it fails a second time
-- fail_job sees the token is already back and gives nothing more. Only a job
-- whose upload reached storage can be run again.
create or replace function public.admin_retry_job(p_job text, p_actor uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
begin
  perform public.assert_service();

  update public.jobs
     set status       = 'queued',
         attempts     = 0,
         worker       = null,
         heartbeat_at = null,
         finished_at  = null,
         state        = jsonb_build_object('stage', 'queued', 'detail', 'Waiting for a worker…'),
         updated_at   = now()
   where id = p_job
     and status = 'failed'
     and source_key is not null
  returning user_id into v_user;
  if v_user is null then
    return false;
  end if;

  insert into public.admin_actions (actor, action, target_user, target_job)
  values (p_actor, 'retry_job', v_user, p_job);
  return true;
end;
$$;

-- ================================================================== grants
revoke all on function public.log_token_change()                          from public, anon, authenticated;
revoke all on function public.log_token_start()                           from public, anon, authenticated;
revoke all on function public.admin_adjust_tokens(uuid, integer, uuid, text) from public, anon, authenticated;
revoke all on function public.admin_refund_job(text, uuid, text)          from public, anon, authenticated;
revoke all on function public.admin_retry_job(text, uuid)                 from public, anon, authenticated;

grant execute on function public.admin_adjust_tokens(uuid, integer, uuid, text) to service_role;
grant execute on function public.admin_refund_job(text, uuid, text)          to service_role;
grant execute on function public.admin_retry_job(text, uuid)                 to service_role;
