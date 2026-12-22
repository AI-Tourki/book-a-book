type Payment = { payment_status: string; tap_charge_id: string | null };

// Back from Tap, the webhook can be a few seconds behind the customer.
// The ids must match: after a retry, the URL can still hold the id of the old attempt.
export const isConfirming = (booking: Payment, tapId?: string) =>
  booking.payment_status === "awaiting_payment" && booking.tap_charge_id === tapId;

export const FAST_POLLS = 15;

// Milliseconds until the next check, or null to stop after about 5 minutes.
// Tap's webhook usually takes seconds, but has taken over a minute.
export function pollDelay(polls: number): number | null {
  if (polls < FAST_POLLS) return 2_000;
  return polls < 70 ? 5_000 : null;
}
