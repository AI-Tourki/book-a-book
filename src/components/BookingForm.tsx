"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { createBooking } from "@/lib/bookings";

const FIELDS = [
  { name: "customer_name", label: "Full name", autoComplete: "name", minLength: 2, maxLength: 100 },
  { name: "email", label: "Email", type: "email", autoComplete: "email", maxLength: 200, pattern: "[^@\\s]+@[^@\\s]+\\.[^@\\s]+" },
  { name: "phone", label: "Kuwait phone, 8 digits", type: "tel", autoComplete: "tel-national", pattern: "[0-9]{8}", title: "8 digits, without +965" },
  { name: "address", label: "Delivery address", autoComplete: "street-address", minLength: 5, maxLength: 300 },
];

export function BookingForm({ seriesId }: { seriesId: string }) {
  const router = useRouter();
  const bookingId = useRef<string>(null); // kept between tries, so a retry cannot create a second booking
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const value = (name: string) => String(form.get(name)).trim();
    setBusy(true);
    setError("");
    try {
      const id = (bookingId.current ??= crypto.randomUUID());
      await createBooking({
        id,
        series_id: seriesId,
        customer_name: value("customer_name"),
        email: value("email"),
        phone: value("phone"),
        address: value("address"),
      });
      router.push(`/bookings/${id}`);
    } catch (cause) {
      console.error(cause);
      setError("We could not save your booking. Check your details and try again.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      {FIELDS.map(({ label, ...input }) => (
        <label key={input.name} className="flex flex-col gap-1">
          {label}
          <input {...input} required className="min-h-12 rounded border border-ink/50 bg-white px-3 text-base" />
        </label>
      ))}
      {error && <p role="alert" className="text-danger">{error}</p>}
      <button disabled={busy} className="button">{busy ? "Saving…" : "Continue to payment"}</button>
    </form>
  );
}
