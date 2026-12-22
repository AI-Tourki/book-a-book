type Payment = { payment_status: string; tap_charge_id: string | null };

// Back from Tap, the webhook can be a few seconds behind the customer.
// The ids must match: after a retry, the URL can still hold the id of the old attempt.
export const isConfirming = (booking: Payment, tapId?: string) =>
  booking.payment_status === "awaiting_payment" && booking.tap_charge_id === tapId;
