import { withSupabase } from "npm:@supabase/server@1.10.0";
import { applyCharge, getCharge, requireEnv } from "../_shared/payments.ts";
import { isValidSignature, type TapCharge } from "../_shared/tap.ts";

Deno.serve(withSupabase({ auth: "none" }, async (req, ctx) => {
  try {
    const claimed = await req.json().catch(() => null) as TapCharge | null;
    if (typeof claimed?.id !== "string" || typeof claimed.amount !== "number") {
      return Response.json({ error: "Invalid charge" }, { status: 400 });
    }
    const hash = req.headers.get("hashstring") ?? "";
    if (!await isValidSignature(claimed, hash, requireEnv("TAP_SECRET_KEY"))) {
      return Response.json({ error: "Invalid signature" }, { status: 401 });
    }

    // The signature does not cover reference.order, so ask Tap for the real charge.
    await applyCharge(ctx.supabaseAdmin, await getCharge(claimed.id));
    return Response.json({ received: true });
  } catch (error) {
    console.error(error);
    // Not 200, so Tap can see the delivery failed.
    return Response.json({ error: "Could not process the charge" }, { status: 500 });
  }
}));
