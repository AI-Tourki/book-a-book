import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { chargeOutcome, isExpired, isValidSignature, matchesPrice } from "../supabase/functions/_shared/tap.ts";

const charge = {
  id: "chg_1",
  status: "CAPTURED",
  amount: 24.5,
  currency: "KWD",
  reference: { gateway: "gw", payment: "pay" },
  transaction: { created: "1700000000000" },
};
// Written out by hand, so a wrong field order in signatureText fails here.
const text = "x_idchg_1x_amount24.500x_currencyKWDx_gateway_referencegwx_payment_referencepayx_statusCAPTUREDx_created1700000000000";
const hash = createHmac("sha256", "secret").update(text).digest("hex");

test("should accept a signature when the charge is untouched", async () => {
  assert.equal(await isValidSignature(charge, hash, "secret"), true);
});

test("should reject a signature when the charge, key or hash is wrong", async () => {
  assert.equal(await isValidSignature({ ...charge, amount: 1 }, hash, "secret"), false);
  assert.equal(await isValidSignature(charge, hash, "other"), false);
  assert.equal(await isValidSignature(charge, "", "secret"), false);
});

test("should keep a charge open when the status is not final or not known", () => {
  assert.equal(chargeOutcome("CAPTURED"), "paid");
  assert.equal(chargeOutcome("DECLINED"), "failed");
  assert.equal(chargeOutcome("TIMEDOUT"), "expired");
  assert.equal(chargeOutcome("INITIATED"), "open");
  assert.equal(chargeOutcome("SOMETHING_NEW"), "open");
});

test("should expire a checkout when 30 minutes have passed", () => {
  const start = Number(charge.transaction.created);
  assert.equal(isExpired(charge, start + 29 * 60_000), false);
  assert.equal(isExpired(charge, start + 31 * 60_000), true);
});

test("should reject a charge when the amount or currency differs", () => {
  assert.equal(matchesPrice(charge, 24.5), true);
  assert.equal(matchesPrice(charge, 24.501), false);
  assert.equal(matchesPrice({ ...charge, currency: "USD" }, 24.5), false);
});
