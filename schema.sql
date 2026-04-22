-- ============================================================
-- Boardly – Supabase Schema
-- Run this entire file in your Supabase SQL Editor
-- (Dashboard → SQL Editor → New query → paste → Run)
-- ============================================================
-- Strategy: create ALL tables first, then add policies.
-- This avoids forward-reference errors between tables.
-- ============================================================


-- ══ STEP 1: Create tables ════════════════════════════════

create table if not exists public.profiles (
  id            uuid references auth.users on delete cascade primary key,
  email         text unique,
  display_name  text,
  created_at    timestamptz default now()
);

create table if not exists public.boards (
  id          uuid default gen_random_uuid() primary key,
  name        text not null,
  color       text default '#5a7f78',
  created_by  uuid references public.profiles(id),
  created_at  timestamptz default now()
);

create table if not exists public.board_members (
  board_id    uuid references public.boards(id) on delete cascade,
  user_id     uuid references public.profiles(id) on delete cascade,
  role        text check (role in ('owner', 'editor')) default 'editor',
  created_at  timestamptz default now(),
  primary key (board_id, user_id)
);

create table if not exists public.lists (
  id          uuid default gen_random_uuid() primary key,
  board_id    uuid references public.boards(id) on delete cascade,
  name        text not null,
  position    int default 0,
  created_at  timestamptz default now()
);

create table if not exists public.cards (
  id           uuid default gen_random_uuid() primary key,
  list_id      uuid references public.lists(id) on delete cascade,
  title        text not null,
  description  text default '',
  due_date     date,
  completed    boolean default false,
  labels       text[] default '{}',
  position     int default 0,
  created_at   timestamptz default now()
);

create table if not exists public.checklist_items (
  id       uuid default gen_random_uuid() primary key,
  card_id  uuid references public.cards(id) on delete cascade,
  text     text not null,
  done     boolean default false,
  position int default 0
);

create table if not exists public.automations (
  id                uuid default gen_random_uuid() primary key,
  board_id          uuid references public.boards(id) on delete cascade,
  active            boolean default true,
  trigger_list_name text,
  action_type       text,
  action_label_id   text,
  label             text,
  created_at        timestamptz default now()
);


-- ══ STEP 2: Enable Row Level Security ════════════════════

alter table public.profiles         enable row level security;
alter table public.boards            enable row level security;
alter table public.board_members     enable row level security;
alter table public.lists             enable row level security;
alter table public.cards             enable row level security;
alter table public.checklist_items   enable row level security;
alter table public.automations       enable row level security;


-- ══ STEP 3: Policies ═════════════════════════════════════

-- ── profiles ──────────────────────────────────────────────

create policy "Anyone can view profiles"
  on public.profiles for select using (true);

create policy "Users can update own profile"
  on public.profiles for update using (auth.uid() = id);

-- ── boards ────────────────────────────────────────────────
-- board_members now exists, so these references are safe

create policy "Members can view boards"
  on public.boards for select using (
    exists (select 1 from public.board_members where board_id = id and user_id = auth.uid())
  );

create policy "Any authed user can create boards"
  on public.boards for insert with check (auth.uid() = created_by);

create policy "Owners can update boards"
  on public.boards for update using (
    exists (select 1 from public.board_members where board_id = id and user_id = auth.uid() and role = 'owner')
  );

create policy "Owners can delete boards"
  on public.boards for delete using (
    exists (select 1 from public.board_members where board_id = id and user_id = auth.uid() and role = 'owner')
  );

-- ── board_members ──────────────────────────────────────────

create policy "Members can view other members"
  on public.board_members for select using (
    board_id in (select board_id from public.board_members where user_id = auth.uid())
  );

create policy "Authed users can insert memberships"
  on public.board_members for insert with check (auth.uid() is not null);

create policy "Owners can update roles"
  on public.board_members for update using (
    board_id in (select board_id from public.board_members where user_id = auth.uid() and role = 'owner')
  );

create policy "Owners can remove members"
  on public.board_members for delete using (
    board_id in (select board_id from public.board_members where user_id = auth.uid() and role = 'owner')
  );

-- ── lists ──────────────────────────────────────────────────

create policy "Board members can view lists"
  on public.lists for select using (
    exists (select 1 from public.board_members where board_id = lists.board_id and user_id = auth.uid())
  );

create policy "Board members can manage lists"
  on public.lists for all using (
    exists (select 1 from public.board_members where board_id = lists.board_id and user_id = auth.uid())
  );

-- ── cards ──────────────────────────────────────────────────

create policy "Board members can view cards"
  on public.cards for select using (
    exists (
      select 1 from public.lists l
      join public.board_members bm on bm.board_id = l.board_id
      where l.id = cards.list_id and bm.user_id = auth.uid()
    )
  );

create policy "Board members can manage cards"
  on public.cards for all using (
    exists (
      select 1 from public.lists l
      join public.board_members bm on bm.board_id = l.board_id
      where l.id = cards.list_id and bm.user_id = auth.uid()
    )
  );

-- ── checklist_items ────────────────────────────────────────

create policy "Board members can manage checklist items"
  on public.checklist_items for all using (
    exists (
      select 1 from public.cards c
      join public.lists l on l.id = c.list_id
      join public.board_members bm on bm.board_id = l.board_id
      where c.id = checklist_items.card_id and bm.user_id = auth.uid()
    )
  );

-- ── automations ────────────────────────────────────────────

create policy "Board members can view automations"
  on public.automations for select using (
    exists (select 1 from public.board_members where board_id = automations.board_id and user_id = auth.uid())
  );

create policy "Owners can manage automations"
  on public.automations for all using (
    exists (select 1 from public.board_members where board_id = automations.board_id and user_id = auth.uid() and role = 'owner')
  );


-- ══ STEP 4: Auto-create profile on signup ════════════════

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, display_name)
  values (new.id, new.email, split_part(new.email, '@', 1))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();
