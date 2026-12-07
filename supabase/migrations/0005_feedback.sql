-- Product feedback: what customers ask for, where they can all see it and
-- vote for the things they want too.
--
-- A customer writes a post (a feature or a bug fix), may attach one file,
-- and every signed in customer can read the posts and vote. The votes are
-- the point: when several people want the same thing they add to one post
-- instead of writing five, and the list sorts itself by how many asked.
--
-- Adds only. Nothing the pipeline or the website already uses is changed, so
-- it is safe to apply while both are running.
--
-- Safe to run again.

-- =================================================================== posts
create table if not exists public.feedback_posts (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users (id) on delete cascade,
  title           text not null check (char_length(title) between 4 and 120),
  details         text not null default '' check (char_length(details) <= 4000),
  category        text not null check (category in ('feature', 'bug')),
  -- Set by staff from the admin, shown on the post.
  status          text not null default 'open'
                  check (status in ('open', 'planned', 'in_progress', 'done', 'declined')),
  -- Where the attached file sits in the 'feedback' bucket, and the name it
  -- had on the customer's device. Null when nothing was attached.
  attachment_key  text,
  attachment_name text,
  -- How many customers have voted. Kept by the trigger below, so reading the
  -- list never has to count.
  votes           integer not null default 0 check (votes >= 0),
  -- Taken off the list by staff, without deleting what was written.
  hidden          boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index if not exists feedback_posts_list_idx
  on public.feedback_posts (votes desc, created_at desc) where not hidden;
create index if not exists feedback_posts_user_idx
  on public.feedback_posts (user_id, created_at desc);

-- =================================================================== votes
-- One row per customer per post. The primary key is what makes a second
-- vote from the same person impossible, however many times it is sent.
create table if not exists public.feedback_votes (
  post_id    uuid not null references public.feedback_posts (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create index if not exists feedback_votes_user_idx on public.feedback_votes (user_id);

create or replace function public.count_feedback_vote()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    update public.feedback_posts set votes = votes + 1 where id = new.post_id;
    return new;
  end if;
  update public.feedback_posts set votes = greatest(0, votes - 1) where id = old.post_id;
  return old;
end;
$$;

drop trigger if exists feedback_votes_count on public.feedback_votes;
create trigger feedback_votes_count
  after insert or delete on public.feedback_votes
  for each row execute function public.count_feedback_vote();

-- ================================================================== access
-- Read and written by the website on the server, with the service key, after
-- it has checked who is signed in. No browser role touches either table, so
-- a post's author is never sent to another customer and a vote cannot be
-- cast in anyone else's name.
alter table public.feedback_posts enable row level security;
alter table public.feedback_votes enable row level security;
revoke all on public.feedback_posts from anon, authenticated;
revoke all on public.feedback_votes from anon, authenticated;
revoke all on function public.count_feedback_vote() from public, anon, authenticated;

-- ============================================================= attachments
-- A private bucket. Nothing in it has a public address: the website hands
-- out a short lived link to the person who attached the file and to staff,
-- and to nobody else. The size and the kinds of file are enforced here, by
-- storage itself, so the limit holds whatever a browser sends.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'feedback',
  'feedback',
  false,
  5242880,
  array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf']
)
on conflict (id) do update
  set public             = false,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
