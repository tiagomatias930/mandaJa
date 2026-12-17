create table if not exists public.app_meta (
  id smallint primary key check (id = 1),
  data jsonb not null default '{}'::jsonb
);

create table if not exists public.app_settings (
  id smallint primary key check (id = 1),
  data jsonb not null
);

create table if not exists public.app_users (
  id text primary key,
  email text not null unique,
  phone text not null,
  role text not null check (role in ('admin', 'user')),
  data jsonb not null
);

create table if not exists public.goals (
  id text primary key,
  user_id text not null references public.app_users(id) on delete cascade,
  data jsonb not null
);
create index if not exists goals_user_id_idx on public.goals(user_id);

create table if not exists public.deposits (
  id text primary key,
  user_id text not null references public.app_users(id) on delete cascade,
  reference_id text not null unique,
  wipay_id text unique,
  status text not null,
  data jsonb not null
);
create index if not exists deposits_user_id_idx on public.deposits(user_id);

create table if not exists public.withdrawals (
  id text primary key,
  user_id text not null references public.app_users(id) on delete cascade,
  cashout_reference text unique,
  wipay_id text unique,
  status text not null,
  data jsonb not null
);
create index if not exists withdrawals_user_id_idx on public.withdrawals(user_id);

create table if not exists public.notifications (
  id text primary key,
  user_id text not null references public.app_users(id) on delete cascade,
  created_at timestamptz not null,
  data jsonb not null
);
create index if not exists notifications_user_created_idx on public.notifications(user_id, created_at desc);

create table if not exists public.push_subscriptions (
  id text primary key,
  user_id text not null references public.app_users(id) on delete cascade,
  endpoint text not null,
  data jsonb not null
);
create index if not exists push_subscriptions_user_id_idx on public.push_subscriptions(user_id);

create table if not exists public.notification_log (
  id text primary key,
  created_at timestamptz not null,
  data jsonb not null
);

alter table public.app_meta enable row level security;
alter table public.app_settings enable row level security;
alter table public.app_users enable row level security;
alter table public.goals enable row level security;
alter table public.deposits enable row level security;
alter table public.withdrawals enable row level security;
alter table public.notifications enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.notification_log enable row level security;
