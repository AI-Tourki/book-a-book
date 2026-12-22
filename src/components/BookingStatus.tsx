"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { getBooking, initiatePayment, watchBooking, type Booking } from "@/lib/bookings";
import { FAST_POLLS, isConfirming, pollDelay } from "@/lib/is-confirming";
import { formatPrice } from "@/lib/series";

const MESSAGES = {
  pending: { title: "Ready to pay", text: "Your details are saved. Pay to confirm the booking.", button: "Pay Now" },
  awaiting_payment: { title: "Payment not finished", text: "Continue where you stopped. You will not be charged twice.", button: "Continue payment" },
  late: { title: "Still confirming your payment", text: "The bank is taking longer than usual. This page updates by itself. If you already paid, you will not be charged again.", button: "Check again" },
  paid: { title: "Booking confirmed", text: "Your payment arrived. We will deliver the set to your address.", button: "" },
  refunded: { title: "Payment refunded", text: "We sent your money back. Your bank decides how soon it appears in your account.", button: "" },
  expired: { title: "Payment time ran out", text: "The payment page closed before you paid. Start again when you are ready.", button: "Try again" },
  failed: { title: "Payment did not go through", text: "You were not charged for this booking. Try again or use another card.", button: "Try again" },
};

export function BookingStatus({ id, tapId }: { id: string; tapId?: string }) {
  const [booking, setBooking] = useState<Booking | null>();
  const [polls, setPolls] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setBooking(await getBooking(id));
    } catch (cause) {
      console.error(cause);
      setError("We could not load your booking. Check your connection and refresh.");
    }
  }, [id]);

  const awaitingWebhook = booking != null && isConfirming(booking, tapId);
  const confirming = awaitingWebhook && polls < FAST_POLLS;
  const nextPoll = awaitingWebhook ? pollDelay(polls) : null;

  useEffect(() => {
    const first = setTimeout(load, 0);
    // The browser's Back button can restore this page frozen, with the button still busy.
    const onShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      setBusy(false);
      void load();
    };
    window.addEventListener("pageshow", onShow);
    return () => {
      clearTimeout(first);
      window.removeEventListener("pageshow", onShow);
    };
  }, [load]);

  useEffect(() => watchBooking(id, load), [id, load]);

  // A backup for when the live connection fails, for example on a weak network.
  useEffect(() => {
    if (nextPoll === null) return;
    const timer = setTimeout(async () => {
      await load();
      setPolls((count) => count + 1);
    }, nextPoll);
    return () => clearTimeout(timer);
  }, [nextPoll, polls, load]);

  async function pay() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const url = await initiatePayment(id);
      if (url) return window.location.assign(url);
      await load();
    } catch (cause) {
      console.error(cause);
      setError("We could not open the payment page. Try again in a moment.");
      await load();
    }
    setBusy(false);
  }

  if (error && !booking) return <p role="alert" className="text-danger">{error}</p>;
  if (booking === undefined) return <p role="status">Loading your booking…</p>;
  if (booking === null) {
    return (
      <>
        <h1 className="heading">Booking not found</h1>
        <p>Bookings open only in the browser that made them.</p>
        <Link href="/" className="button">See all series</Link>
      </>
    );
  }

  const message = MESSAGES[awaitingWebhook ? "late" : booking.payment_status];
  return (
    <>
      <div role="status" className="flex flex-col gap-2">
        <h1 className="heading">{confirming ? "Confirming your payment" : message.title}</h1>
        <p>{confirming ? "This takes a few seconds. Keep this page open." : message.text}</p>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 border-y border-ink/20 py-4">
        <dt>Set</dt><dd>{booking.series.title}, {booking.series.book_count} books</dd>
        <dt>Name</dt><dd>{booking.customer_name}</dd>
        <dt>Address</dt><dd>{booking.address}</dd>
        <dt>Total</dt><dd className="font-semibold">{formatPrice(booking.amount)}</dd>
      </dl>
      {error && <p role="alert" className="text-danger">{error}</p>}
      {message.button && !confirming && (
        <button onClick={pay} disabled={busy} className="button">{busy ? "One moment…" : message.button}</button>
      )}
      {!message.button && <Link href="/" className="button">See all series</Link>}
    </>
  );
}
