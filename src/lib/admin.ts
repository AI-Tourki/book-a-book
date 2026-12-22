import { createClient } from "@supabase/supabase-js";
import type { Booking } from "./bookings";
import { key, url } from "./supabase";

// Its own storage, so signing in as admin does not replace the guest session that owns this browser's bookings.
const supabase = createClient(url, key, { auth: { storageKey: "admin" } });

export type AdminBooking = Booking & {
  email: string;
  phone: string;
  created_at: string;
  tap_refund_id: string | null;
  payment_events: { id: number; old_status: string; new_status: string; source: string; created_at: string }[];
};

export async function isAdmin(): Promise<boolean> {
  const { data: auth } = await supabase.auth.getSession();
  if (!auth.session) return false;
  const { data, error } = await supabase.from("admins").select("user_id").maybeSingle();
  if (error) throw error;
  return data !== null;
}

export async function signIn(email: string, password: string): Promise<boolean> {
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error?.code === "invalid_credentials") return false;
  if (error) throw error;
  return isAdmin();
}

export async function signOut(): Promise<void> {
  const { error } = await supabase.auth.signOut({ scope: "local" });
  if (error) throw error;
}

export async function listBookings(): Promise<AdminBooking[]> {
  const { data, error } = await supabase
    .from("bookings")
    .select("id, amount, payment_status, tap_charge_id, tap_refund_id, customer_name, email, phone, address, created_at, series(title, book_count), payment_events(id, old_status, new_status, source, created_at)")
    .order("created_at", { ascending: false })
    .order("id", { referencedTable: "payment_events" })
    .limit(100) // shortcut: the newest 100 bookings only, add pages when there are more
    .overrideTypes<AdminBooking[], { merge: false }>();
  if (error) throw error;
  return data;
}

export async function refundBooking(bookingId: string): Promise<"refunded" | "refused" | "open"> {
  const { data, error } = await supabase.functions.invoke("refund-booking", { body: { bookingId } });
  if (error) throw error;
  return data.result;
}
