create table if not exists public.budgets (
  id text primary key,
  user_id text not null references public.app_users(id) on delete cascade,
  data jsonb not null
);
create index if not exists budgets_user_id_idx on public.budgets(user_id);

create table if not exists public.budget_entries (
  id text primary key,
  user_id text not null references public.app_users(id) on delete cascade,
  created_at timestamptz not null,
  data jsonb not null
);
create index if not exists budget_entries_user_created_idx on public.budget_entries(user_id, created_at desc);

alter table public.budgets enable row level security;
alter table public.budget_entries enable row level security;
