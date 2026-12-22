// Local stand-in for Tap, because the real one cannot reach localhost. Never deployed.
import { createHmac, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { signatureText, type TapCharge } from "../supabase/functions/_shared/tap.ts";

export const PORT = 8787;
export const SECRET_KEY = "sk_test_local_fake";
const WEBHOOK_URL = "http://127.0.0.1:54321/functions/v1/payment-webhook";

type FakeCharge = TapCharge & { redirect: { url: string } };
export const charges = new Map<string, FakeCharge>();
const chargeIdByKey = new Map<string, string>();

export const sign = (charge: TapCharge) =>
  createHmac("sha256", SECRET_KEY).update(signatureText(charge)).digest("hex");

export function sendWebhook(charge: TapCharge, hashstring = sign(charge)): Promise<Response> {
  return fetch(WEBHOOK_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", hashstring },
    body: JSON.stringify(charge),
  });
}

function createCharge(body: Record<string, unknown> & { reference: { idempotent: string; order: string } }) {
  const existing = charges.get(chargeIdByKey.get(body.reference.idempotent) ?? "");
  if (existing) return existing;
  const id = `chg_TS${randomUUID()}`;
  const charge = {
    ...body,
    id,
    status: "INITIATED",
    reference: { ...body.reference, gateway: "gw_1", payment: "pay_1" },
    transaction: { created: String(Date.now()), url: `http://localhost:${PORT}/pay/${id}` },
  } as unknown as FakeCharge;
  charges.set(id, charge);
  chargeIdByKey.set(body.reference.idempotent, id);
  return charge;
}

const page = (charge: FakeCharge) => `<!doctype html><meta name="viewport" content="width=device-width">
<title>Fake Tap</title><body style="font:18px system-ui;max-width:24rem;margin:4rem auto;padding:0 1rem">
<h1>Fake Tap checkout</h1><p>${charge.amount.toFixed(3)} ${charge.currency} (${charge.status})</p>
${["CAPTURED", "DECLINED", "CANCELLED", "TIMEDOUT"].map((status) =>
  `<form method="post" action="/pay/${charge.id}/${status}"><button style="font:inherit;padding:.75rem;width:100%;margin:.25rem 0">${status}</button></form>`).join("")}`;

export const server = createServer(async (req, res) => {
  try {
    const [, root, id = "", status] = (req.url ?? "").split("?")[0].split("/");
    const charge = charges.get(id);

    if (root === "charges" && req.headers.authorization !== `Bearer ${SECRET_KEY}`) {
      res.writeHead(401).end();
    } else if (root === "charges" && req.method === "POST") {
      let body = "";
      for await (const chunk of req) body += chunk;
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(createCharge(JSON.parse(body))));
    } else if (!charge) {
      res.writeHead(404).end("Not found");
    } else if (root === "charges") {
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(charge));
    } else if (req.method === "POST" && status) {
      charge.status = status;
      await sendWebhook(charge);
      res.writeHead(303, { Location: `${charge.redirect.url}?tap_id=${charge.id}` }).end();
    } else {
      res.writeHead(200, { "Content-Type": "text/html" }).end(page(charge));
    }
  } catch (error) {
    console.error(error);
    res.writeHead(500).end();
  }
});

if (process.argv[1]?.endsWith("fake-tap.ts")) server.listen(PORT, () => console.log(`Fake Tap on http://localhost:${PORT}`));
