import { withSupabase } from "npm:@supabase/server@1.10.0";
import { applyRefund, type Booking, createRefund, getRefund } from "../_shared/payments.ts";
import { refundOutcome } from "../_shared/tap.ts";

Deno.serve(withSupabase({ auth: "user" }, async (req, ctx) => {
  try {
    // Read as the caller: RLS shows a row here only to an admin.
    const { data: admin, error: adminError } = await ctx.supabase.from("admins").select("user_id").maybeSingle();
    if (adminError) throw adminError;
    if (!admin) return Response.json({ error: "Admins only" }, { status: 403 });

    const body = await req.json().catch(() => null);
    const bookingId = body?.bookingId;
    if (typeof bookingId !== "string" || !/^[0-9a-f-]{36}$/.test(bookingId)) {
      return Response.json({ error: "A valid bookingId is required" }, { status: 400 });
    }

    const { data, error } = await ctx.supabaseAdmin.from("bookings").select("*").eq("id", bookingId).maybeSingle();
    if (error) throw error;
    if (!data) return Response.json({ error: "Booking not found" }, { status: 404 });
    const booking = data as Booking;
    if (booking.payment_status === "refunded") return Response.json({ result: "refunded" });
    if (booking.payment_status !== "paid") {
      return Response.json({ error: "Only a paid booking can be refunded" }, { status: 409 });
    }

    // A refund that was still open is checked again, never sent twice.
    const refund = booking.tap_refund_id ? await getRefund(booking.tap_refund_id) : await createRefund(booking);
    const { error: saveError } = await ctx.supabaseAdmin
      .from("bookings").update({ tap_refund_id: refund.id })
      .eq("id", booking.id).eq("payment_status", "paid").eq("refund_attempt", booking.refund_attempt);
    if (saveError) throw saveError;
    await applyRefund(ctx.supabaseAdmin, refund);
    return Response.json({ result: refundOutcome(refund.status) });
  } catch (error) {
    console.error(error);
    return Response.json({ error: "Could not refund the booking" }, { status: 502 });
  }
}));
