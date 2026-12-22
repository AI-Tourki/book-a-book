import { withSupabase } from "npm:@supabase/server@1.10.0";
import { applyCharge, type Booking, createCharge, endAttempt, getCharge } from "../_shared/payments.ts";
import { chargeOutcome, isExpired } from "../_shared/tap.ts";

Deno.serve(withSupabase({ auth: "user" }, async (req, ctx) => {
  async function saveCharge(chargeId: string, url: string | null, booking: Booking) {
    const { error } = await ctx.supabaseAdmin
      .from("bookings")
      .update({ payment_status: "awaiting_payment", tap_charge_id: chargeId, checkout_url: url })
      .eq("id", booking.id)
      .eq("attempt", booking.attempt)
      .neq("payment_status", "paid"); // the webhook may have been faster
    if (error) throw error;
  }

  try {
    const body = await req.json().catch(() => null);
    const bookingId = body?.bookingId;
    if (typeof bookingId !== "string" || !/^[0-9a-f-]{36}$/.test(bookingId)) {
      return Response.json({ error: "A valid bookingId is required" }, { status: 400 });
    }

    // The first round may find that the old attempt ended. The second round starts a new one.
    for (let round = 0; round < 2; round++) {
      // Read as the customer, so RLS hides other people's bookings.
      const { data, error } = await ctx.supabase.from("bookings").select("*").eq("id", bookingId).maybeSingle();
      if (error) throw error;
      if (!data) return Response.json({ error: "Booking not found" }, { status: 404 });
      const booking = data as Booking;
      if (booking.payment_status === "paid") return Response.json({ paid: true });

      const charge = booking.tap_charge_id ? await getCharge(booking.tap_charge_id) : await createCharge(booking);

      if (chargeOutcome(charge.status) !== "open") {
        // Covers a lost webhook. Saving the id first tells applyCharge this is the current attempt.
        await saveCharge(charge.id, null, booking);
        await applyCharge(ctx.supabaseAdmin, charge);
        continue;
      }
      if (isExpired(charge)) {
        await endAttempt(ctx.supabaseAdmin, booking.id, booking.attempt, "expired");
        continue;
      }

      const url = booking.checkout_url ?? charge.transaction?.url;
      if (!url) throw new Error(`Charge ${charge.id} has no checkout URL`);
      await saveCharge(charge.id, url, booking);
      return Response.json({ url });
    }

    const { data } = await ctx.supabase.from("bookings").select("payment_status").eq("id", bookingId).single();
    if (data?.payment_status === "paid") return Response.json({ paid: true });
    throw new Error(`No open checkout for booking ${bookingId}`);
  } catch (error) {
    console.error(error);
    return Response.json({ error: "Could not start the payment" }, { status: 502 });
  }
}));
