import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { CHECKOUT_MINUTES, chargeOutcome, CURRENCY, matchesPrice, type TapCharge } from "./tap.ts";

export type Booking = {
  id: string;
  customer_name: string;
  email: string;
  phone: string;
  amount: number;
  payment_status: string;
  attempt: number;
  tap_charge_id: string | null;
  checkout_url: string | null;
};

export function requireEnv(name: string): string {
  const value = Deno.env.get(name)?.trim(); // a pasted space breaks the webhook signature
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

async function tapRequest(path: string, body?: unknown): Promise<TapCharge> {
  // TAP_API_URL is set only locally, to point at scripts/fake-tap.ts
  const response = await fetch((Deno.env.get("TAP_API_URL") ?? "https://api.tap.company/v2") + path, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${requireEnv("TAP_SECRET_KEY")}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`Tap answered ${response.status}: ${await response.text()}`);
  return await response.json();
}

export const getCharge = (id: string) => tapRequest(`/charges/${encodeURIComponent(id)}`);

export function createCharge(booking: Booking): Promise<TapCharge> {
  return tapRequest("/charges", {
    amount: booking.amount,
    currency: CURRENCY,
    threeDSecure: true,
    description: `Booking ${booking.id}`,
    // Same booking + same attempt = same key, so a double-tap gets the same charge back.
    reference: { order: booking.id, idempotent: `${booking.id}-${booking.attempt}` },
    customer: {
      first_name: booking.customer_name,
      email: booking.email,
      phone: { country_code: "965", number: booking.phone },
    },
    source: { id: "src_all" },
    transaction: { expiry: { period: CHECKOUT_MINUTES, type: "MINUTE" } },
    post: { url: `${requireEnv("SUPABASE_URL")}/functions/v1/payment-webhook` },
    redirect: { url: `${requireEnv("SITE_URL")}/bookings/${booking.id}` },
  });
}

// Ends the current attempt. Matching on `attempt` makes a repeated call do nothing.
export async function endAttempt(
  admin: SupabaseClient, bookingId: string, attempt: number, result: "failed" | "expired",
): Promise<void> {
  const { error } = await admin
    .from("bookings")
    .update({ payment_status: result, attempt: attempt + 1, tap_charge_id: null, checkout_url: null })
    .eq("id", bookingId)
    .eq("attempt", attempt)
    .neq("payment_status", "paid");
  if (error) throw error;
}

// The only place a booking becomes `paid`.
// `charge` must come from Tap's API (getCharge or createCharge), never from a request body.
export async function applyCharge(admin: SupabaseClient, charge: TapCharge): Promise<void> {
  const outcome = chargeOutcome(charge.status);
  const bookingId = charge.reference?.order ?? "";
  if (outcome === "open" || !/^[0-9a-f-]{36}$/.test(bookingId)) return;

  const { data: booking, error } = await admin
    .from("bookings").select("amount, attempt, tap_charge_id").eq("id", bookingId).maybeSingle();
  if (error) throw error;
  if (!booking) return console.error(`Charge ${charge.id} has no booking ${bookingId}`);

  if (outcome !== "paid") {
    // A late failure from an old attempt must not cancel the current one.
    if (booking.tap_charge_id === charge.id) await endAttempt(admin, bookingId, booking.attempt, outcome);
    return;
  }

  if (!matchesPrice(charge, booking.amount)) {
    return console.error(`Charge ${charge.id} does not match the price of booking ${bookingId}`);
  }

  const { data: updated, error: updateError } = await admin
    .from("bookings")
    .update({ payment_status: "paid", tap_charge_id: charge.id, checkout_url: null })
    .eq("id", bookingId)
    .neq("payment_status", "paid")
    .select("id");
  if (updateError) throw updateError;
  if (updated.length > 0) return;

  const { data: paid, error: readError } = await admin
    .from("bookings").select("tap_charge_id").eq("id", bookingId).single();
  if (readError) throw readError;
  // shortcut: a second real payment is only logged, build automatic refunds if it ever happens
  if (paid.tap_charge_id !== charge.id) {
    console.error(`REFUND NEEDED: booking ${bookingId} was also paid by ${charge.id}`);
  }
}
