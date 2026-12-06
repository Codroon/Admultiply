-- Launch: plans the server can trust, jobs in the database, tokens that only
-- the server moves, and the columns billing needs.
--
-- Everything in this file ADDS. Nothing here takes anything away from the
-- product as it runs today, so it is safe to apply before the new pipeline
-- and website are deployed. What takes things away (a customer being able to
-- set their own plan, the old token functions) is in 0003_lockdown.sql, and
-- that one is applied after the deploy.
--
-- Safe to run again: every statement is written to be idempotent.

-- =================================================================== plans
-- What each plan gives, where the server can read it. src/lib/plans.ts holds
-- the same numbers for the price cards; this is the copy that decides what a
-- customer is actually allowed, so the two must be changed together.
create table if not exists public.plans (
  id             text primary key,
  monthly_tokens integer not null check (monthly_tokens > 0),
  -- Hi res downloads with no watermark, captions and re-cuts. Every paid plan
  -- has it and Free does not.
  hd             boolean not null,
  -- For people reading the table. Stripe is the authority on what is charged.
  price_usd      integer not null default 0
);

insert into public.plans (id, monthly_tokens, hd, price_usd) values
  ('free',      3, false,  0),
  ('plus',      5, true,   9),
  ('starter',  10, true,  16),
  ('creator',  25, true,  39),
  ('pro',      50, true,  69),
  ('business', 80, true,  99)
on conflict (id) do update
  set monthly_tokens = excluded.monthly_tokens,
      hd             = excluded.hd,
      price_usd      = excluded.price_usd;

alter table public.plans enable row level security;
drop policy if exists "plans are readable by everyone" on public.plans;
create policy "plans are readable by everyone"
  on public.plans for select using (true);
revoke all on public.plans from anon, authenticated;
grant select on public.plans to anon, authenticated;

-- ================================================================ profiles
alter table public.profiles
  add column if not exists stripe_customer_id     text,
  add column if not exists stripe_subscription_id text,
  add column if not exists subscription_status    text,
  add column if not exists current_period_end     timestamptz,
  add column if not exists cancel_at_period_end   boolean not null default false,
  -- When the monthly allowance is next due. Accounts with a Stripe
  -- subscription are renewed by Stripe's invoice instead, see below.
  add column if not exists tokens_renew_at        timestamptz not null default (now() + interval '1 month');

create unique index if not exists profiles_stripe_customer_id_key
  on public.profiles (stripe_customer_id)
  where stripe_customer_id is not null;

-- ==================================================================== jobs
-- One row per upload. This replaces the browser's local storage as the place
-- a customer's library lives, and it is also the waiting line: the pipeline
-- takes the oldest 'queued' row, and a row that stops being worked on goes
-- back in the line by itself.
create table if not exists public.jobs (
  id             text primary key,
  user_id        uuid not null references auth.users (id) on delete cascade,
  status         text not null default 'uploading'
                 check (status in ('uploading', 'queued', 'processing', 'ready', 'failed')),
  file_name      text not null default '',
  -- Where the uploaded video sits in storage. Null until the upload lands.
  source_key     text,
  -- Decided by the server from the plan at upload time. Never by the browser.
  options        jsonb not null default '{}'::jsonb,
  -- What the dashboard draws: stage, detail, category, product, the planned
  -- storylines and the finished cuts with their storage keys.
  state          jsonb not null default '{}'::jsonb,
  attempts       integer not null default 0,
  worker         text,
  heartbeat_at   timestamptz,
  -- A failed job gives its token back exactly once. This is what "once" means.
  token_refunded boolean not null default false,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  finished_at    timestamptz
);

create index if not exists jobs_user_created_idx on public.jobs (user_id, created_at desc);
create index if not exists jobs_queue_idx on public.jobs (created_at) where status = 'queued';
create index if not exists jobs_working_idx on public.jobs (heartbeat_at)
  where status in ('uploading', 'processing');

alter table public.jobs enable row level security;
drop policy if exists "jobs are readable by their owner" on public.jobs;
create policy "jobs are readable by their owner"
  on public.jobs for select using (auth.uid() = user_id);
-- Read only for customers. Only the pipeline writes, with the service key,
-- which is not subject to these grants.
revoke all on public.jobs from anon, authenticated;
grant select on public.jobs to authenticated;

-- ========================================================= webhook receipts
-- Stripe delivers an event at least once, sometimes more. Each id is written
-- here before it is acted on, so a repeat is recognised and skipped.
create table if not exists public.stripe_events (
  id          text primary key,
  type        text not null,
  received_at timestamptz not null default now()
);
alter table public.stripe_events enable row level security;
revoke all on public.stripe_events from anon, authenticated;

-- =============================================================== functions
-- Two kinds below. The ones a signed in customer may call take no user id
-- and act on auth.uid() only. The ones the server calls take a user id, and
-- for that reason must never be reachable from a browser: Supabase grants
-- new functions to anon and authenticated by default, so each is revoked by
-- name and also refuses for itself when the caller is not the service key.

create or replace function public.assert_service()
returns void
language plpgsql
stable
set search_path = public
as $$
declare
  db_role text := coalesce(current_setting('role', true), '');
  claims  text := coalesce(current_setting('request.jwt.claims', true), '');
begin
  -- The API runs every request as a database role picked from the key it was
  -- sent: anon for a visitor, authenticated for a signed in customer and
  -- service_role for the service key. A browser can only ever be the first
  -- two. This holds inside a security definer function too, which is why it
  -- is read here rather than current_user.
  if db_role in ('anon', 'authenticated') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if db_role = 'service_role' then
    return;
  end if;
  -- Not one of the API's roles: the SQL editor or a migration, which is the
  -- owner and carries no claims. Anything that does carry claims has to be
  -- the service key.
  if claims <> '' and (claims::jsonb ->> 'role') is distinct from 'service_role' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
end;
$$;

-- -------------------------------------------------------- monthly allowance
-- Tokens are set to the plan's allowance once a month. Unused tokens do not
-- carry over, which is what the Terms and the FAQ both say. It runs when it
-- is needed (opening the dashboard, starting an upload) rather than on a
-- timer, so there is no scheduled job to forget about or to fail quietly.
--
-- Accounts with a Stripe subscription are skipped: their month is Stripe's
-- billing period, and the paid invoice is what renews them.
create or replace function public.renew_tokens_if_due(p_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.profiles p
     set tokens          = pl.monthly_tokens,
         tokens_renew_at = now() + interval '1 month',
         updated_at      = now()
    from public.plans pl
   where p.id = p_user
     and pl.id = p.plan
     and p.stripe_subscription_id is null
     and p.tokens_renew_at <= now();
end;
$$;

-- The customer's own way in. No argument, so it can only ever renew the
-- caller, and only when a renewal is actually due.
create or replace function public.touch_account()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return;
  end if;
  perform public.renew_tokens_if_due(auth.uid());
end;
$$;

-- ------------------------------------------------------------ taking a job
-- Everything that decides whether an upload may start, in one transaction:
-- the monthly renewal, the limit on jobs in flight, the hourly ceiling on
-- what the whole service will spend, and the token. The row lock on the
-- profile is what stops two tabs spending the same last token.
--
-- Error codes the pipeline turns into sentences:
--   P0001 no tokens      P0003 too many of your own jobs in flight
--   P0002 no profile     P0004 the service is at its hourly ceiling
create or replace function public.reserve_job(
  p_user         uuid,
  p_id           text,
  p_file_name    text,
  p_captions     boolean,
  p_max_active   integer,
  p_max_per_hour integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_plan    text;
  v_hd      boolean;
  v_tokens  integer;
  v_active  integer;
  v_recent  integer;
  v_options jsonb;
begin
  perform public.assert_service();
  perform public.renew_tokens_if_due(p_user);

  select p.plan into v_plan
    from public.profiles p
   where p.id = p_user
     for update;
  if not found then
    raise exception 'no profile' using errcode = 'P0002';
  end if;
  select coalesce((select pl.hd from public.plans pl where pl.id = v_plan), false) into v_hd;

  select count(*) into v_active
    from public.jobs
   where user_id = p_user and status in ('uploading', 'queued', 'processing');
  if v_active >= p_max_active then
    raise exception 'too many jobs in flight' using errcode = 'P0003';
  end if;

  select count(*) into v_recent
    from public.jobs
   where created_at > now() - interval '1 hour';
  if v_recent >= p_max_per_hour then
    raise exception 'service is busy' using errcode = 'P0004';
  end if;

  update public.profiles
     set tokens = tokens - 1, updated_at = now()
   where id = p_user and tokens > 0
  returning tokens into v_tokens;
  if v_tokens is null then
    raise exception 'no tokens remaining' using errcode = 'P0001';
  end if;

  -- Captions are a paid feature. Asked for on Free, they are simply off.
  v_options := jsonb_build_object('captions', coalesce(p_captions, false) and v_hd);

  insert into public.jobs (id, user_id, status, file_name, options, state, heartbeat_at)
  values (
    p_id, p_user, 'uploading', coalesce(p_file_name, ''), v_options,
    jsonb_build_object('stage', 'queued', 'detail', 'Uploading your video…'),
    now()
  );

  return jsonb_build_object('tokens', v_tokens, 'plan', v_plan, 'hd', v_hd, 'options', v_options);
end;
$$;

-- ---------------------------------------------------------- failing a job
-- Marks a job failed and gives the token back, once. A finished job is never
-- failed after the fact, and a job that already gave its token back does not
-- give it back again however many times this is called.
create or replace function public.fail_job(p_id text, p_error text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user     uuid;
  v_status   text;
  v_refunded boolean;
begin
  perform public.assert_service();

  select user_id, status, token_refunded
    into v_user, v_status, v_refunded
    from public.jobs
   where id = p_id
     for update;
  if not found or v_status = 'ready' then
    return;
  end if;

  update public.jobs
     set status         = 'failed',
         state          = state || jsonb_build_object(
                            'stage', 'failed', 'detail', '', 'error', coalesce(p_error, '')),
         token_refunded = true,
         worker         = null,
         finished_at    = coalesce(finished_at, now()),
         updated_at     = now()
   where id = p_id;

  if not v_refunded then
    update public.profiles
       set tokens = tokens + 1, updated_at = now()
     where id = v_user;
  end if;
end;
$$;

-- -------------------------------------------------------- the waiting line
-- Hands the oldest waiting job to a worker. SKIP LOCKED is what lets several
-- workers ask at the same moment and each get a different job, with none of
-- them waiting on another.
create or replace function public.claim_job(p_worker text)
returns setof public.jobs
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_service();
  return query
  update public.jobs j
     set status       = 'processing',
         worker       = p_worker,
         heartbeat_at = now(),
         attempts     = j.attempts + 1,
         updated_at   = now()
   where j.id = (
           select q.id
             from public.jobs q
            where q.status = 'queued'
            order by q.created_at
            limit 1
              for update skip locked
         )
  returning j.*;
end;
$$;

-- Puts abandoned work back in the line. A worker says "still on it" every
-- few seconds; a job that has gone quiet belonged to a server that restarted
-- or crashed. It gets another go, up to p_max_attempts, and after that it
-- fails with the token returned. An upload that never finished arriving is
-- failed the same way. Returns how many rows it touched.
create or replace function public.recover_jobs(
  p_stale_seconds  integer,
  p_upload_seconds integer,
  p_max_attempts   integer
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  r       record;
  touched integer := 0;
begin
  perform public.assert_service();

  for r in
    select id, attempts
      from public.jobs
     where status = 'processing'
       and heartbeat_at < now() - make_interval(secs => p_stale_seconds)
       for update skip locked
  loop
    if r.attempts < p_max_attempts then
      update public.jobs
         set status     = 'queued',
             worker     = null,
             state      = jsonb_build_object('stage', 'queued', 'detail', 'Waiting for a worker…'),
             updated_at = now()
       where id = r.id;
    else
      perform public.fail_job(
        r.id, 'We could not finish this video. Your token has been returned. Please upload it again.');
    end if;
    touched := touched + 1;
  end loop;

  for r in
    select id
      from public.jobs
     where status = 'uploading'
       and heartbeat_at < now() - make_interval(secs => p_upload_seconds)
       for update skip locked
  loop
    perform public.fail_job(
      r.id, 'That upload did not finish. Your token has been returned. Please try again.');
    touched := touched + 1;
  end loop;

  return touched;
end;
$$;

-- Writes one cut without touching the others. A re-cut changes a single
-- variation of a finished job, and two re-cuts on the same job would
-- otherwise each write the whole state back and one would undo the other.
create or replace function public.set_job_variation(
  p_id        text,
  p_index     integer,
  p_variation jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_service();
  update public.jobs
     set state      = jsonb_set(state, array['variations', p_index::text], p_variation, false),
         updated_at = now()
   where id = p_id;
end;
$$;

-- ---------------------------------------------------------------- billing
-- The one place a plan changes. Called by the Stripe webhook and by nothing
-- else, so what a customer has is always what Stripe says they paid for.
--
-- The webhook passes the subscription as Stripe has it right now, and this
-- works out what that means for the tokens. Deciding it here, against the
-- locked row, is what makes it safe for Stripe to deliver events twice or in
-- the wrong order, both of which it does.
--
--   start   a subscription this account did not have: the month starts now,
--           full allowance
--   cycle   a renewal invoice was paid: full allowance again
--   change  the same subscription moved to another plan mid month: the
--           difference between the two allowances is added or taken away,
--           so switching up and down cannot be used to refill
--   sync    only a status or a date changed, tokens are left alone
--
-- Returns which of the four it was.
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
  v_new      integer;
  v_old      integer;
  v_did      text;
begin
  perform public.assert_service();

  select monthly_tokens into v_new from public.plans where id = p_plan;
  if v_new is null then
    raise exception 'unknown plan %', p_plan using errcode = 'P0005';
  end if;

  select plan, tokens, stripe_subscription_id
    into v_old_plan, v_tokens, v_old_sub
    from public.profiles where id = p_user for update;
  if not found then
    raise exception 'no profile' using errcode = 'P0002';
  end if;
  select coalesce((select monthly_tokens from public.plans where id = v_old_plan), 0) into v_old;

  if v_old_sub is distinct from p_subscription then
    v_did := 'start';
    v_tokens := v_new;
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

-- A subscription that has ended. Back to Free, keeping whatever is left up
-- to what Free allows, with Free's own month starting now.
--
-- It names the subscription that ended and does nothing unless that is the
-- one the account is on. A late notice about an old subscription must not
-- take away a new one the customer has since paid for.
create or replace function public.end_subscription(p_user uuid, p_subscription text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_free integer;
  v_hit  integer;
begin
  perform public.assert_service();
  select monthly_tokens into v_free from public.plans where id = 'free';

  update public.profiles
     set plan                   = 'free',
         tokens                 = least(tokens, coalesce(v_free, 3)),
         stripe_subscription_id = null,
         subscription_status    = 'canceled',
         current_period_end     = null,
         cancel_at_period_end   = false,
         tokens_renew_at        = now() + interval '1 month',
         updated_at             = now()
   where id = p_user
     and stripe_subscription_id = p_subscription;
  get diagnostics v_hit = row_count;
  return v_hit > 0;
end;
$$;

-- ------------------------------------------------------------------ grants
-- Supabase grants every new function in public to anon and authenticated.
-- Take that back for everything, then hand out exactly what is meant.
revoke all on function public.assert_service()                                              from public, anon, authenticated;
revoke all on function public.renew_tokens_if_due(uuid)                                     from public, anon, authenticated;
revoke all on function public.touch_account()                                               from public, anon, authenticated;
revoke all on function public.reserve_job(uuid, text, text, boolean, integer, integer)      from public, anon, authenticated;
revoke all on function public.fail_job(text, text)                                          from public, anon, authenticated;
revoke all on function public.claim_job(text)                                               from public, anon, authenticated;
revoke all on function public.recover_jobs(integer, integer, integer)                       from public, anon, authenticated;
revoke all on function public.set_job_variation(text, integer, jsonb)                       from public, anon, authenticated;
revoke all on function public.apply_subscription(uuid, text, text, text, text, timestamptz, boolean, boolean)
                                                                                            from public, anon, authenticated;
revoke all on function public.end_subscription(uuid, text)                                        from public, anon, authenticated;

grant execute on function public.touch_account()                                            to authenticated;

grant execute on function public.assert_service()                                           to service_role;
grant execute on function public.renew_tokens_if_due(uuid)                                  to service_role;
grant execute on function public.reserve_job(uuid, text, text, boolean, integer, integer)   to service_role;
grant execute on function public.fail_job(text, text)                                       to service_role;
grant execute on function public.claim_job(text)                                            to service_role;
grant execute on function public.recover_jobs(integer, integer, integer)                    to service_role;
grant execute on function public.set_job_variation(text, integer, jsonb)                    to service_role;
grant execute on function public.apply_subscription(uuid, text, text, text, text, timestamptz, boolean, boolean)
                                                                                            to service_role;
grant execute on function public.end_subscription(uuid, text)                                     to service_role;
