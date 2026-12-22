// Runs the real database and edge functions against the fake Tap.
// Needs `supabase start`. Stop `npm run fake-tap` first: this starts its own.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { createClient } from "@supabase/supabase-js";
import { charges, nextRefund, PORT, refunds, sendWebhook, server } from "../scripts/fake-tap.ts";

const URL = "http://127.0.0.1:54321";
const KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
assert.ok(KEY, "Set NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");

const newClient = () => createClient(URL, KEY, { auth: { persistSession: false } });
const customer = newClient();
const admin = newClient();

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

// Things only the database owner can do, like adding an admin or running the expiry job now.
const sql = (query: string) =>
  execFileSync("supabase", ["db", "query", "--local", query], { stdio: ["ignore", "pipe", "pipe"] });

async function events(id: string) {
  const { data, error } = await admin.from("payment_events")
    .select("old_status, new_status, source").eq("booking_id", id).order("id");
  assert.equal(error, null);
  return data?.map((event) => `${event.old_status} > ${event.new_status} (${event.source})`);
}

async function refund(bookingId: string, client = admin) {
  const { data, error } = await client.functions.invoke("refund-booking", { body: { bookingId } });
  return { result: data?.result, status: error?.context?.status ?? 200 };
}

async function bookAndPay() {
  const id = await book();
  await checkout(id);
  await finish(id, "CAPTURED");
  return id;
}

const refundsFor = (id: string) => [...refunds.values()].filter((item) => item.charge_id === chargesFor(id).at(-1)?.id);

before(async () => {
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(PORT, resolve));
  const { error } = await customer.auth.signInAnonymously();
  assert.equal(error, null);
  const { data, error: signUpError } = await admin.auth.signUp({ email: `admin-${randomUUID()}@example.com`, password: randomUUID() });
  assert.equal(signUpError, null);
  sql(`insert into public.admins values ('${data.user?.id}')`);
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

test("should log every status change with its source", async () => {
  const id = await book();
  await checkout(id);
  await finish(id, "DECLINED");
  await checkout(id);
  await finish(id, "CAPTURED");
  await finish(id, "CAPTURED");
  await refund(id);
  assert.deepEqual(await events(id), [
    "pending > awaiting_payment (checkout)",
    "awaiting_payment > failed (webhook)",
    "failed > awaiting_payment (checkout)",
    "awaiting_payment > paid (webhook)",
    "paid > refunded (refund)",
  ]);
});

test("should hide the history and refuse refunds when the user is not an admin", async () => {
  const id = await bookAndPay();
  const { data } = await customer.from("payment_events").select("id");
  assert.deepEqual(data, []);
  assert.equal((await refund(id, customer)).status, 403);
  assert.equal((await refund(id, newClient())).status, 401);
  const forged = await customer.from("admins").insert({ user_id: (await customer.auth.getUser()).data.user?.id });
  assert.equal(forged.error?.code, "42501");
  const history = await admin.from("payment_events").delete().eq("booking_id", id);
  assert.equal(history.error?.code, "42501");
  assert.equal((await read(id)).payment_status, "paid");
});

test("should refund once when the admin double-taps, and stay refunded after a late payment webhook", async () => {
  const id = await bookAndPay();
  const answers = await Promise.all([refund(id), refund(id), refund(id)]);
  assert.deepEqual(answers.map((answer) => answer.result), ["refunded", "refunded", "refunded"]);
  assert.equal(refundsFor(id).length, 1);
  assert.equal(refundsFor(id)[0].amount, 26.25);
  await finish(id, "CAPTURED"); // Tap still calls a refunded charge CAPTURED
  assert.equal((await read(id)).payment_status, "refunded");
  assert.deepEqual((await checkout(id)).data, { paid: true });
  assert.equal(chargesFor(id).length, 1);
});

test("should stay paid while a refund is open, then follow the refund webhook", async () => {
  const id = await bookAndPay();
  nextRefund.status = "PENDING";
  assert.equal((await refund(id)).result, "open");
  nextRefund.status = "REFUNDED";
  assert.equal((await refund(id)).result, "open"); // checks the open refund, does not start another
  assert.equal(refundsFor(id).length, 1);
  assert.equal((await read(id)).payment_status, "paid");
  const [open] = refundsFor(id);
  assert.equal((await sendWebhook({ ...open, status: "REFUNDED" }, "0".repeat(64))).status, 401);
  // Correctly signed, but Tap's own record still says PENDING.
  await sendWebhook({ ...open, status: "REFUNDED" });
  assert.equal((await read(id)).payment_status, "paid");
  open.status = "REFUNDED";
  assert.equal((await sendWebhook(open)).status, 200);
  assert.equal((await read(id)).payment_status, "refunded");
});

test("should stay paid when Tap refuses the refund, and allow another try", async () => {
  const id = await bookAndPay();
  nextRefund.status = "DECLINED";
  assert.equal((await refund(id)).result, "refused");
  nextRefund.status = "REFUNDED";
  assert.equal((await read(id)).payment_status, "paid");
  assert.equal((await refund(id)).result, "refunded");
  assert.equal((await read(id)).payment_status, "refunded");
});

test("should refuse the refund when the booking is not paid", async () => {
  const id = await book();
  await checkout(id);
  assert.equal((await refund(id)).status, 409);
});

test("should expire an abandoned checkout, but still find a payment that arrived", async () => {
  const [old, recent] = [await book(), await book()];
  await checkout(old);
  await checkout(recent);
  sql(`update public.payment_events set created_at = now() - interval '41 minutes' where booking_id = '${old}'`);
  sql("select private.expire_bookings()");
  assert.equal((await read(old)).payment_status, "expired");
  assert.equal((await read(recent)).payment_status, "awaiting_payment");
  chargesFor(old)[0].status = "CAPTURED"; // the webhook was lost
  assert.deepEqual((await checkout(old)).data, { paid: true });
  assert.equal(chargesFor(old).length, 1);
  assert.deepEqual((await events(old))?.slice(1), [
    "awaiting_payment > expired (cron)",
    "expired > paid (checkout)",
  ]);
});

test("should tell the customer's page about a status change, and nobody else", { timeout: 20_000 }, async () => {
  const id = await book();
  const stranger = newClient();
  await stranger.auth.signInAnonymously();
  const seen: string[] = [];
  const listen = (client: typeof customer, name: string) => new Promise<void>((resolve, reject) => {
    client.channel(`booking-${id}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "bookings", filter: `id=eq.${id}` },
        (change) => seen.push(`${name}: ${change.new.payment_status}`))
      .on("system", {}, (message) => message.status === "ok" ? resolve() : reject(new Error(message.message)))
      .subscribe();
  });
  await Promise.all([listen(customer, "customer"), listen(stranger, "stranger")]);
  await checkout(id);
  await finish(id, "CAPTURED");
  for (let tries = 0; tries < 50 && seen.length < 2; tries++) await new Promise((done) => setTimeout(done, 100));
  await Promise.all([customer.removeAllChannels(), stranger.removeAllChannels()]);
  assert.deepEqual(seen, ["customer: awaiting_payment", "customer: paid"]);
});
