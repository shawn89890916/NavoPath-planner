create table public.navopath_notice_history (
  uid uuid not null references auth.users(id) on delete cascade,
  revision text not null check(length(revision) between 1 and 256),
  zh text check(length(zh)<=8192), en text check(length(en)<=8192),
  dismissed_at timestamptz not null default now(),
  primary key(uid,revision)
);
alter table public.navopath_notice_history enable row level security;
revoke all on public.navopath_notice_history from anon,authenticated,public;
grant select,insert(uid,revision,zh,en) on public.navopath_notice_history to authenticated;
create policy own_history on public.navopath_notice_history for select to authenticated using(uid=(select auth.uid()));
create policy own_dismissal on public.navopath_notice_history for insert to authenticated with check(uid=(select auth.uid()));
