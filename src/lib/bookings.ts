import { supabase } from "./supabase";

export type Booking = {
  id: string;
  amount: number;
  payment_status: "pending" | "awaiting_payment" | "paid" | "failed" | "expired" | "refunded";
  tap_charge_id: string | null;
  customer_name: string;
  address: string;
  series: { title: string; book_count: number };
};

export type BookingDetails = {
  id: string;
  series_id: string;
  customer_name: string;
  email: string;
  phone: string;
  address: string;
};

export async function createBooking(details: BookingDetails): Promise<void> {
  const { data } = await supabase.auth.getSession();
  if (!data.session) {
    const { error } = await supabase.auth.signInAnonymously();
    if (error) throw error;
  }
  const { error } = await supabase.from("bookings").insert(details);
  // 23505 = this id already exists: an earlier tap saved the booking but its answer got lost.
  if (error && error.code !== "23505") throw error;
}

export async function getBooking(id: string): Promise<Booking | null> {
  const { data, error } = await supabase
    .from("bookings")
    .select("id, amount, payment_status, tap_charge_id, customer_name, address, series(title, book_count)")
    .eq("id", id)
    .maybeSingle()
    .overrideTypes<Booking, { merge: false }>();
  if (error) throw error;
  return data;
}

// Calls onChange when the booking changes, and after every reconnect, because changes in between are not sent again.
export function watchBooking(id: string, onChange: () => void): () => void {
  const channel = supabase
    .channel(`booking-${id}`)
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "bookings", filter: `id=eq.${id}` }, onChange)
    .subscribe((status) => { if (status === "SUBSCRIBED") onChange(); });
  return () => void supabase.removeChannel(channel);
}

// Returns the Tap page to open, or null when the booking turns out to be paid already.
export async function initiatePayment(bookingId: string): Promise<string | null> {
  const { data, error } = await supabase.functions.invoke<{ url?: string }>("initiate-payment", { body: { bookingId } });
  if (error) throw error;
  return data?.url ?? null;
}
