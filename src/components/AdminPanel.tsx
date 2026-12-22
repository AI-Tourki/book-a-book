"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminBookingItem } from "@/components/AdminBookingItem";
import { AdminSignIn } from "@/components/AdminSignIn";
import { isAdmin, listBookings, signOut, type AdminBooking } from "@/lib/admin";

export function AdminPanel() {
  // undefined = still loading, null = not signed in as an admin
  const [bookings, setBookings] = useState<AdminBooking[] | null>();
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setBookings((await isAdmin()) ? await listBookings() : null);
      setError("");
    } catch (cause) {
      console.error(cause);
      setError("We could not load the bookings. Check your connection and refresh.");
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(load, 0);
    return () => clearTimeout(first);
  }, [load]);

  async function leave() {
    try {
      await signOut();
      setBookings(null);
    } catch (cause) {
      console.error(cause);
      setError("We could not sign you out. Try again.");
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="heading">Bookings</h1>
        {bookings && <button onClick={leave} className="min-h-11 cursor-pointer underline">Sign out</button>}
      </div>
      {error && <p role="alert" className="text-danger">{error}</p>}
      {bookings === undefined && !error && <p role="status">Loading…</p>}
      {bookings === null && <AdminSignIn onSignedIn={load} />}
      {bookings?.length === 0 && <p>No bookings yet.</p>}
      {bookings && bookings.length > 0 && (
        <ul className="flex flex-col border-t border-ink/20">
          {bookings.map((booking) => <AdminBookingItem key={booking.id} booking={booking} onChange={load} />)}
        </ul>
      )}
    </div>
  );
}
