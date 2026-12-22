"use client";

import { useState } from "react";
import { refundBooking, type AdminBooking } from "@/lib/admin";
import { formatPrice } from "@/lib/series";

const STATUS = {
  pending: "Not started",
  awaiting_payment: "Awaiting payment",
  paid: "Paid",
  failed: "Failed",
  expired: "Expired",
  refunded: "Refunded",
};

const RESULT = {
  refunded: "",
  open: "Tap is still working on this refund. Check it again later.",
  refused: "Tap refused the refund. The booking is still paid.",
};

const formatDate = (date: string) =>
  new Date(date).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "medium", timeZone: "Asia/Kuwait" });
const label = (status: string) => STATUS[status as keyof typeof STATUS] ?? status;

export function AdminBookingItem({ booking, onChange }: { booking: AdminBooking; onChange: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const refundOpen = booking.tap_refund_id !== null;

  async function refund() {
    if (busy) return;
    const question = `Refund ${formatPrice(booking.amount)} to ${booking.customer_name}? This cannot be undone.`;
    if (!refundOpen && !window.confirm(question)) return;
    setBusy(true);
    try {
      setMessage(RESULT[await refundBooking(booking.id)]);
    } catch (cause) {
      console.error(cause);
      setMessage("The refund did not go through. Check this payment in Tap before trying again.");
    }
    await onChange();
    setBusy(false);
  }

  return (
    <li className="flex flex-col gap-3 border-b border-ink/20 py-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h2 className="font-serif text-xl">{booking.series.title}</h2>
        <p><strong>{label(booking.payment_status)}</strong>, {formatPrice(booking.amount)}</p>
      </div>
      <p className="wrap-anywhere">{booking.customer_name}, {booking.phone}, {booking.email}<br />{booking.address}</p>
      <details>
        <summary className="flex min-h-11 cursor-pointer items-center underline">Payment history</summary>
        <ol className="flex flex-col gap-2 pt-2">
          <li>{formatDate(booking.created_at)}: booked</li>
          {booking.payment_events.map((event) => (
            <li key={event.id}>
              {formatDate(event.created_at)}: {label(event.old_status)} → {label(event.new_status)} ({event.source})
            </li>
          ))}
        </ol>
      </details>
      {message && <p role="alert">{message}</p>}
      {booking.payment_status === "paid" && (
        <button onClick={refund} disabled={busy} className="button self-start">
          {busy ? "One moment…" : refundOpen ? "Check refund" : "Refund"}
        </button>
      )}
    </li>
  );
}
