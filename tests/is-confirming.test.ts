import assert from "node:assert/strict";
import { test } from "node:test";
import { isConfirming } from "../src/lib/is-confirming.ts";

const booking = { payment_status: "awaiting_payment", tap_charge_id: "chg_new" };

test("should wait for the webhook when the customer returns from the current charge", () => {
  assert.equal(isConfirming(booking, "chg_new"), true);
});

test("should offer payment again when the URL holds an old charge or none", () => {
  assert.equal(isConfirming(booking, "chg_old"), false);
  assert.equal(isConfirming(booking, undefined), false);
});
