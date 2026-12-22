-- Add an admin by hand: insert into public.admins values ('<user id>');
create table public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);

alter table public.admins enable row level security;
revoke all on public.admins from anon, authenticated, service_role;
grant select on public.admins to authenticated;

create policy "Admins see that they are admins" on public.admins
for select to authenticated using ((select auth.uid()) = user_id);

-- Admins read everything and still write nothing: refunds go through the refund-booking function.
create policy "Admins read all bookings" on public.bookings
for select to authenticated using ((select auth.uid()) in (select user_id from public.admins));

create policy "Admins read all payment events" on public.payment_events
for select to authenticated using ((select auth.uid()) in (select user_id from public.admins));
grant select on public.payment_events to authenticated;

alter table public.bookings
  -- Part of the Tap idempotency key. Goes up only when a refund was refused.
  add column refund_attempt int not null default 1,
  add column tap_refund_id text,
  drop constraint bookings_payment_status_check,
  add constraint bookings_payment_status_check
    check (payment_status in ('pending', 'awaiting_payment', 'paid', 'failed', 'expired', 'refunded'));

create index bookings_tap_charge_id_idx on public.bookings (tap_charge_id);
