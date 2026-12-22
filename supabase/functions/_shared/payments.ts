import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import {
  CHECKOUT_MINUTES, chargeOutcome, CURRENCY, matchesPrice, refundOutcome, type TapCharge, type TapRefund,
} from "./tap.ts";

// Which part of the system changed the status. Ends up in payment_events.
type Source = "checkout" | "webhook";

// Tap still calls a refunded charge CAPTURED, so a late webhook must not touch `refunded` either.
export const SETTLED = "(paid,refunded)";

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
  tap_refund_id: string | null;
  refund_attempt: number;
};

export function requireEnv(name: string): string {
  const value = Deno.env.get(name)?.trim(); // a pasted space breaks the webhook signature
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

const webhookUrl = () => `${requireEnv("SUPABASE_URL")}/functions/v1/payment-webhook`;

async function tapRequest<T = TapCharge>(path: string, body?: unknown): Promise<T> {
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

export const getRefund = (id: string) => tapRequest<TapRefund>(`/refunds/${encodeURIComponent(id)}`);

export function createRefund(booking: Booking): Promise<TapRefund> {
  return tapRequest<TapRefund>("/refunds", {
    charge_id: booking.tap_charge_id,
    amount: booking.amount,
    currency: CURRENCY,
    reason: "requested_by_customer",
    reference: { merchant: booking.id, idempotent: `${booking.id}-refund-${booking.refund_attempt}` },
    post: { url: webhookUrl() },
  });
}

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
    post: { url: webhookUrl() },
    redirect: { url: `${requireEnv("SITE_URL")}/bookings/${booking.id}` },
  });
}

// Ends the current attempt. Matching on `attempt` makes a repeated call do nothing.
export async function endAttempt(
  admin: SupabaseClient, bookingId: string, attempt: number, result: "failed" | "expired", source: Source,
): Promise<void> {
  const { error } = await admin
    .from("bookings")
    .update({ payment_status: result, status_source: source, attempt: attempt + 1, tap_charge_id: null, checkout_url: null })
    .eq("id", bookingId)
    .eq("attempt", attempt)
    .not("payment_status", "in", SETTLED);
  if (error) throw error;
}

// The only place a booking becomes `paid`.
// `charge` must come from Tap's API (getCharge or createCharge), never from a request body.
export async function applyCharge(admin: SupabaseClient, charge: TapCharge, source: Source): Promise<void> {
  const outcome = chargeOutcome(charge.status);
  const bookingId = charge.reference?.order ?? "";
  if (outcome === "open" || !/^[0-9a-f-]{36}$/.test(bookingId)) return;

  const { data: booking, error } = await admin
    .from("bookings").select("amount, attempt, tap_charge_id").eq("id", bookingId).maybeSingle();
  if (error) throw error;
  if (!booking) return console.error(`Charge ${charge.id} has no booking ${bookingId}`);

  if (outcome !== "paid") {
    // A late failure from an old attempt must not cancel the current one.
    if (booking.tap_charge_id === charge.id) await endAttempt(admin, bookingId, booking.attempt, outcome, source);
    return;
  }

  if (!matchesPrice(charge, booking.amount)) {
    return console.error(`Charge ${charge.id} does not match the price of booking ${bookingId}`);
  }

  const { data: updated, error: updateError } = await admin
    .from("bookings")
    .update({ payment_status: "paid", status_source: source, tap_charge_id: charge.id, checkout_url: null })
    .eq("id", bookingId)
    .not("payment_status", "in", SETTLED)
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

// The only place a booking becomes `refunded`.
// `refund` must come from Tap's API, never from a request body.
export async function applyRefund(admin: SupabaseClient, refund: TapRefund): Promise<void> {
  const outcome = refundOutcome(refund.status);
  if (outcome === "open") return;

  const { data: booking, error } = await admin
    .from("bookings").select("id, amount, refund_attempt, tap_refund_id")
    .eq("tap_charge_id", refund.charge_id).eq("payment_status", "paid").maybeSingle();
  if (error) throw error;
  if (!booking) return; // the same webhook again, or a refund of a charge we do not know

  if (outcome === "refunded" && !matchesPrice(refund, booking.amount)) {
    return console.error(`Refund ${refund.id} is not the full price of booking ${booking.id}`);
  }
  // A late refusal from an old attempt must not cancel the current one.
  if (outcome === "refused" && booking.tap_refund_id !== refund.id) return;

  const change = outcome === "refunded"
    ? { payment_status: "refunded", status_source: "refund", tap_refund_id: refund.id }
    : { tap_refund_id: null, refund_attempt: booking.refund_attempt + 1 };
  const { error: updateError } = await admin
    .from("bookings").update(change)
    .eq("id", booking.id).eq("payment_status", "paid").eq("refund_attempt", booking.refund_attempt);
  if (updateError) throw updateError;
}
