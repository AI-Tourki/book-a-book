alter table public.bookings drop constraint bookings_payment_status_check;

-- One statement, because the old 'pending' (at Tap) and the new 'pending' (not started) mean different things.
update public.bookings
set payment_status = case payment_status
  when 'unpaid' then 'pending'
  when 'pending' then 'awaiting_payment'
end
where payment_status in ('unpaid', 'pending');

alter table public.bookings
  alter column payment_status set default 'pending',
  add constraint bookings_payment_status_check
    check (payment_status in ('pending', 'awaiting_payment', 'paid', 'failed', 'expired'));
