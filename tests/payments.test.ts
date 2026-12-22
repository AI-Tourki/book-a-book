// Runs the real database and edge functions against the fake Tap.
// Needs `supabase start`. Stop `npm run fake-tap` first: this starts its own.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { createClient } from "@supabase/supabase-js";
import { charges, PORT, sendWebhook, server } from "../scripts/fake-tap.ts";

const URL = "http://127.0.0.1:54321";
const KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
assert.ok(KEY, "Set NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");

const newClient = () => createClient(URL, KEY, { auth: { persistSession: false } });
const customer = newClient();

const details = () => ({
  id: randomUUID() as string,
  series_id: "dune",
  customer_name: "Test Reader",
  email: "reader@example.com",
  phone: "50000000",
  address: "Block 1, Street 2",
});

async function book() {
  const booking = details();
  const { error } = await customer.from("bookings").insert(booking);
  assert.equal(error, null);
  return booking.id;
}

async function checkout(bookingId: string, client = customer, extra = {}) {
  const { data, error } = await client.functions.invoke("initiate-payment", { body: { bookingId, ...extra } });
  return { data, status: error?.context?.status ?? 200 };
}

async function read(id: string) {
  const { data, error } = await customer.from("bookings").select("*").eq("id", id).single();
  assert.equal(error, null);
  return data;
}

const chargesFor = (id: string) => [...charges.values()].filter((charge) => charge.reference?.order === id);

async function finish(id: string, status: string) {
  const charge = chargesFor(id).at(-1);
  assert.ok(charge);
  charge.status = status;
  assert.equal((await sendWebhook(charge)).status, 200);
  return charge;
}

before(async () => {
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(PORT, resolve));
  const { error } = await customer.auth.signInAnonymously();
  assert.equal(error, null);
});
after(() => { server.closeAllConnections(); server.close(); });

test("should refuse the write when a customer sets payment_status, amount or user_id", async () => {
  for (const extra of [{ payment_status: "paid" }, { amount: 0.1 }, { user_id: randomUUID() }]) {
    const { error } = await customer.from("bookings").insert({ ...details(), ...extra });
    assert.equal(error?.code, "42501");
  }
  const id = await book();
  const { error } = await customer.from("bookings").update({ payment_status: "paid" }).eq("id", id);
  assert.equal(error?.code, "42501");
  const visitor = await newClient().from("bookings").update({ payment_status: "paid" }).eq("id", id);
  assert.equal(visitor.error?.code, "42501");
  const booking = await read(id);
  assert.equal(booking.payment_status, "pending");
  assert.equal(booking.amount, 26.25);
});

test("should hide a booking when another customer asks for it", async () => {
  const id = await book();
  const stranger = newClient();
  await stranger.auth.signInAnonymously();
  const { data } = await stranger.from("bookings").select("id").eq("id", id);
  assert.deepEqual(data, []);
  assert.equal((await checkout(id, stranger)).status, 404);
});

test("should charge the database price when the request body contains another price", async () => {
  const id = await book();
  await checkout(id, customer, { amount: 0.1, price: 0.1, currency: "USD" });
  const [charge] = chargesFor(id);
  assert.equal(charge.amount, 26.25);
  assert.equal(charge.currency, "KWD");
});

test("should create one charge when the customer double-taps", async () => {
  const id = await book();
  const answers = await Promise.all([checkout(id), checkout(id), checkout(id)]);
  assert.ok(answers[0].data.url);
  assert.equal(new Set(answers.map((answer) => answer.data.url)).size, 1);
  assert.equal(chargesFor(id).length, 1);
  assert.equal((await read(id)).payment_status, "awaiting_payment");
});

test("should be paid once when the webhook arrives twice, and stay paid after a late failure", async () => {
  const id = await book();
  await checkout(id);
  await finish(id, "CAPTURED");
  await finish(id, "CAPTURED");
  assert.equal((await read(id)).payment_status, "paid");
  await finish(id, "DECLINED");
  assert.equal((await read(id)).payment_status, "paid");
  assert.deepEqual((await checkout(id)).data, { paid: true });
});

test("should start a new charge when the card was declined", async () => {
  const id = await book();
  await checkout(id);
  const declined = await finish(id, "DECLINED");
  assert.equal((await read(id)).payment_status, "failed");
  await checkout(id);
  assert.equal(chargesFor(id).length, 2);
  // The old failure arrives again and must not touch the new attempt.
  await sendWebhook(declined);
  assert.equal((await read(id)).payment_status, "awaiting_payment");
  await finish(id, "CAPTURED");
  assert.equal((await read(id)).payment_status, "paid");
});

test("should be expired, and payable again, when Tap reports a timeout", async () => {
  const id = await book();
  await checkout(id);
  await finish(id, "TIMEDOUT");
  assert.equal((await read(id)).payment_status, "expired");
  await checkout(id);
  await finish(id, "CAPTURED");
  assert.equal((await read(id)).payment_status, "paid");
});

test("should resume the same checkout when it was abandoned, and replace it once expired", async () => {
  const id = await book();
  const first = await checkout(id);
  assert.equal((await checkout(id)).data.url, first.data.url);
  const [charge] = chargesFor(id);
  charge.transaction = { ...charge.transaction, created: String(Date.now() - 31 * 60_000) };
  assert.notEqual((await checkout(id)).data.url, first.data.url);
  assert.equal(chargesFor(id).length, 2);
});

test("should become paid when the webhook was lost and the customer presses pay again", async () => {
  const id = await book();
  await checkout(id);
  chargesFor(id)[0].status = "CAPTURED";
  assert.deepEqual((await checkout(id)).data, { paid: true });
  assert.equal((await read(id)).payment_status, "paid");
});

test("should ignore the webhook when it is forged or the amount is wrong", async () => {
  const id = await book();
  await checkout(id);
  const [charge] = chargesFor(id);
  const forged = await sendWebhook({ ...charge, status: "CAPTURED" }, "0".repeat(64));
  assert.equal(forged.status, 401);
  // Correctly signed, but Tap's own record still says INITIATED.
  await sendWebhook({ ...charge, status: "CAPTURED" });
  assert.equal((await read(id)).payment_status, "awaiting_payment");
  charge.amount = 0.1;
  await finish(id, "CAPTURED");
  assert.equal((await read(id)).payment_status, "awaiting_payment");
});
