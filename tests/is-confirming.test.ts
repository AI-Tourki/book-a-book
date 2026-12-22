import assert from "node:assert/strict";
import { test } from "node:test";
import { isConfirming, pollDelay } from "../src/lib/is-confirming.ts";

const booking = { payment_status: "awaiting_payment", tap_charge_id: "chg_new" };

test("should wait for the webhook when the customer returns from the current charge", () => {
  assert.equal(isConfirming(booking, "chg_new"), true);
});

test("should offer payment again when the URL holds an old charge or none", () => {
  assert.equal(isConfirming(booking, "chg_old"), false);
  assert.equal(isConfirming(booking, undefined), false);
});

test("should keep checking for several minutes when the webhook is late", () => {
  let waited = 0;
  let polls = 0;
  for (let delay = pollDelay(0); delay !== null; delay = pollDelay(++polls)) waited += delay;
  assert.ok(waited >= 5 * 60_000, `gave up after ${waited / 1000} seconds`);
  assert.ok(polls < 100, `${polls} requests is too many`);
});
