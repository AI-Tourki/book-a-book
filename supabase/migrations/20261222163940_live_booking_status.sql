-- Sends booking changes to the browser. RLS still decides who receives them.
alter publication supabase_realtime add table public.bookings;
