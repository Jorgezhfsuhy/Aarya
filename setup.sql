-- Aarya ordering backend. Paste this whole file into Supabase → SQL Editor → Run.

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  restaurant text not null check (restaurant in ('frangos','mirchi','murasaki','aarya')),
  type text not null check (type in ('delivery','dine','franchise')),
  customer_name text not null check (length(customer_name) between 1 and 120),
  phone text not null check (length(phone) between 3 and 40),
  address text check (length(address) <= 600),
  notes text check (length(notes) <= 1000),
  items jsonb not null default '[]',
  subtotal numeric(8,2) not null default 0,
  delivery_fee numeric(8,2) not null default 0,
  total numeric(8,2) not null default 0,
  booking_date date,
  booking_time text,
  guests int,
  extra jsonb not null default '{}',
  status text not null default 'new' check (status in ('new','preparing','out','done','rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Which restaurant each staff login can see: 'frangos', 'mirchi', 'murasaki', or 'all'
create table if not exists public.staff (
  user_id uuid primary key references auth.users(id) on delete cascade,
  restaurant text not null check (restaurant in ('frangos','mirchi','murasaki','all'))
);

alter table public.orders enable row level security;
alter table public.staff enable row level security;

-- Customers (not logged in) can ONLY create new orders. They cannot read or change anything.
drop policy if exists "customers place orders" on public.orders;
create policy "customers place orders" on public.orders for insert to anon
  with check (status = 'new' and delivery_fee in (0, 2));

-- Staff can read and update only their own restaurant's orders.
drop policy if exists "staff read orders" on public.orders;
create policy "staff read orders" on public.orders for select to authenticated
  using (exists (select 1 from public.staff s where s.user_id = auth.uid()
         and (s.restaurant = 'all' or s.restaurant = orders.restaurant)));
drop policy if exists "staff update orders" on public.orders;
create policy "staff update orders" on public.orders for update to authenticated
  using (exists (select 1 from public.staff s where s.user_id = auth.uid()
         and (s.restaurant = 'all' or s.restaurant = orders.restaurant)))
  with check (true);
drop policy if exists "staff see own row" on public.staff;
create policy "staff see own row" on public.staff for select to authenticated using (user_id = auth.uid());

-- Lets a customer check the status of ONE order by its code (nothing else is exposed).
create or replace function public.track_order(p_code text)
returns table(status text, type text) language sql security definer set search_path = public as
$$ select o.status, o.type from public.orders o where o.code = p_code limit 1 $$;
revoke all on function public.track_order(text) from public;
grant execute on function public.track_order(text) to anon, authenticated;

create or replace function public.touch_updated() returns trigger language plpgsql as
$$ begin new.updated_at = now(); return new; end $$;
drop trigger if exists orders_touch on public.orders;
create trigger orders_touch before update on public.orders for each row execute function public.touch_updated();

-- AFTER you create staff users (Authentication → Users → Add user), link each one:
-- insert into public.staff (user_id, restaurant) values ('PASTE-USER-UUID-HERE', 'mirchi');
-- Use 'all' for yourself so you see everything, including franchise enquiries.
