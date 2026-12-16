-- The waitlist.
--
-- This table is older than the migrations in this folder. It was made by hand
-- in the Supabase dashboard in July 2026, so a new project built from these
-- files would have come up without it. This is the same table, written down.
--
-- The waitlist closed at launch. The table stays because the admin still lists
-- the addresses it collected, and the daily check that the database is awake
-- (src/app/api/keepalive/route.ts) counts its rows.
--
-- Safe to run again, and changes nothing where the table already exists.

create table if not exists public.waitlist (
  id               uuid primary key default gen_random_uuid(),
  email            text not null unique,
  company          text not null,
  business_type    text,
  ad_spend         text,
  platforms        text[],
  challenge        text,
  beta_access      boolean,
  survey_completed boolean default false,
  created_at       timestamptz default now(),
  updated_at       timestamptz default now()
);

-- Row level security with no policy: no browser role can read or write a
-- row. Only the server does, with the service key.
alter table public.waitlist enable row level security;
