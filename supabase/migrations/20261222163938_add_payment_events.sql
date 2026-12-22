-- Every update of payment_status also says what caused it. The trigger below copies it to the log.
alter table public.bookings
  add column status_source text not null default 'checkout'
    check (status_source in ('checkout', 'webhook', 'cron', 'refund'));

create table public.payment_events (
  id bigint generated always as identity primary key,
  booking_id uuid not null references public.bookings (id),
  old_status text not null,
  new_status text not null,
  source text not null,
  created_at timestamptz not null default now()
);

create index payment_events_booking_id_idx on public.payment_events (booking_id, created_at);

-- A trigger, not code in the edge functions, so no status change can skip the log.
create function public.log_payment_event() returns trigger
language plpgsql set search_path = '' as $$
begin
  insert into public.payment_events (booking_id, old_status, new_status, source)
  values (new.id, old.payment_status, new.payment_status, new.status_source);
  return null;
end;
$$;

create trigger log_payment_event after update on public.bookings
for each row when (old.payment_status is distinct from new.payment_status)
execute function public.log_payment_event();

-- No UPDATE or DELETE for the API roles: history is only ever added to.
alter table public.payment_events enable row level security;
revoke all on public.payment_events from anon, authenticated, service_role;
grant select, insert on public.payment_events to service_role;

-- Outside the public schema, so the API cannot call it.
create schema private;

-- Tap's checkout closes after 30 minutes. The extra 10 leave time for a late webhook.
-- The charge id stays on the booking: if the payment did arrive, "Try again" finds it instead of charging twice.
create function private.expire_bookings() returns void
language sql set search_path = '' as $$
  update public.bookings as booking
  set payment_status = 'expired', status_source = 'cron'
  where booking.payment_status = 'awaiting_payment'
    and not exists (
      select 1 from public.payment_events as event
      where event.booking_id = booking.id and event.created_at > now() - interval '40 minutes'
    );
$$;

create extension if not exists pg_cron;
select cron.schedule('expire-bookings', '*/5 * * * *', 'select private.expire_bookings()');
