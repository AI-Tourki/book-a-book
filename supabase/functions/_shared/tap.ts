// Pure Tap rules: no Deno, no database. This lets Node test them directly.

export type TapCharge = {
  id: string;
  status: string;
  amount: number;
  currency: string;
  reference?: { gateway?: string; payment?: string; order?: string };
  transaction?: { created?: string; url?: string };
  created?: string; // refunds carry the date here, charges inside `transaction`
};

export type TapRefund = TapCharge & { charge_id: string };

export const CURRENCY = "KWD";
export const CHECKOUT_MINUTES = 30;

export const formatAmount = (amount: number) => amount.toFixed(3);

// Field order comes from https://developers.tap.company/docs/webhook
export function signatureText(charge: TapCharge): string {
  return [
    `x_id${charge.id}`,
    `x_amount${formatAmount(charge.amount)}`,
    `x_currency${charge.currency}`,
    `x_gateway_reference${charge.reference?.gateway ?? ""}`,
    `x_payment_reference${charge.reference?.payment ?? ""}`,
    `x_status${charge.status}`,
    `x_created${charge.transaction?.created ?? charge.created ?? ""}`,
  ].join("");
}

export async function isValidSignature(charge: TapCharge, hash: string, secretKey: string): Promise<boolean> {
  if (!/^[0-9a-f]{64}$/i.test(hash)) return false;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw", encoder.encode(secretKey), { name: "HMAC", hash: "SHA-256" }, false, ["verify"],
  );
  const bytes = Uint8Array.from(hash.match(/../g) ?? [], (pair) => parseInt(pair, 16));
  // verify() compares in constant time, unlike ===
  return crypto.subtle.verify("HMAC", key, bytes, encoder.encode(signatureText(charge)));
}

// Tap's docs do not define these statuses, so the split follows their names.
const EXPIRED = ["ABANDONED", "TIMEDOUT"];
const FAILED = ["CANCELLED", "FAILED", "DECLINED", "RESTRICTED", "VOID", "UNKNOWN"];

export function chargeOutcome(status: string): "paid" | "failed" | "expired" | "open" {
  if (status === "CAPTURED") return "paid";
  if (EXPIRED.includes(status)) return "expired";
  // A status we have never seen stays open: guessing "failed" could lead to a second charge.
  return FAILED.includes(status) ? "failed" : "open";
}

export function refundOutcome(status: string): "refunded" | "refused" | "open" {
  if (status === "REFUNDED") return "refunded";
  // Anything else, like PENDING, stays open: guessing "refused" could lead to a second refund.
  return ["DECLINED", "FAILED", "RESTRICTED", "REJECTED"].includes(status) ? "refused" : "open";
}

export function isExpired(charge: TapCharge, now = Date.now()): boolean {
  return now > Number(charge.transaction?.created) + CHECKOUT_MINUTES * 60_000;
}

export function matchesPrice(charge: TapCharge, amount: number): boolean {
  return charge.currency === CURRENCY && formatAmount(charge.amount) === formatAmount(amount);
}
