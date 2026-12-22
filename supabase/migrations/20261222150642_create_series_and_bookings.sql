create table public.series (
  id text primary key,
  title text not null,
  author text not null,
  book_count int not null check (book_count > 0),
  description text not null,
  price numeric(10, 3) not null check (price > 0), -- KWD has 3 decimals
  spine_color text not null
);

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id),
  series_id text not null references public.series (id),
  customer_name text not null check (char_length(customer_name) between 2 and 100),
  email text not null check (char_length(email) <= 200 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone text not null check (phone ~ '^[0-9]{8}$'),
  address text not null check (char_length(address) between 5 and 300),
  amount numeric(10, 3) not null,
  payment_status text not null default 'unpaid'
    check (payment_status in ('unpaid', 'pending', 'paid', 'failed')),
  -- Part of the Tap idempotency key. Goes up only when an attempt has ended.
  attempt int not null default 1,
  tap_charge_id text,
  checkout_url text,
  created_at timestamptz not null default now()
);

create index bookings_user_id_idx on public.bookings (user_id);
create index bookings_series_id_idx on public.bookings (series_id);

-- Copies the price at booking time, so the browser never chooses what it pays.
create function public.set_booking_amount() returns trigger
language plpgsql set search_path = '' as $$
begin
  select price into new.amount from public.series where id = new.series_id;
  return new;
end;
$$;

create trigger set_booking_amount before insert on public.bookings
for each row execute function public.set_booking_amount();

-- RLS decides which ROWS a customer can touch.
alter table public.series enable row level security;
alter table public.bookings enable row level security;

create policy "Anyone can read series" on public.series
for select to anon, authenticated using (true);

create policy "Customers read their own bookings" on public.bookings
for select to authenticated using ((select auth.uid()) = user_id);

create policy "Customers create their own bookings" on public.bookings
for insert to authenticated with check ((select auth.uid()) = user_id);

-- Grants decide which COLUMNS. Customers can write only the ones listed here:
-- payment_status, amount and user_id are missing on purpose, and nobody gets UPDATE.
revoke all on public.series, public.bookings from anon, authenticated;
grant select on public.series to anon, authenticated;
grant select on public.bookings to authenticated;
grant insert (id, series_id, customer_name, email, phone, address)
  on public.bookings to authenticated;

-- The edge functions run as service_role.
grant select on public.series to service_role;
grant select, update on public.bookings to service_role;
