# Book a Book

Buy a complete book series in one booking. Next.js, Supabase and Tap Payments, prices in KWD.

## How a payment works

1. The booking form saves a row in `bookings`. A database trigger copies the price, so the browser never sends one.
2. **Pay Now** calls the `initiate-payment` edge function. It creates a Tap charge and the browser opens Tap's page.
3. Tap calls the `payment-webhook` edge function. It checks the signature, asks Tap for the charge, compares the amount, then sets `paid`, `failed` or `expired`.
4. The customer returns to `/bookings/[id]`, which only reads the status.

`payment_status`: `pending` (not started) → `awaiting_payment` (Tap page opened) → `paid`, `failed` or `expired`. The last two can be tried again.

Tap has no webhook setting to fill in here: every charge sends the webhook URL in `post.url` (see `createCharge`), built from the project's own URL.

Browser users have no permission to write `payment_status` (see the grants in `supabase/migrations`). Only the edge functions do.

## Run it locally

You need Docker and the Supabase CLI. Create `.env.local` with the values `supabase start` prints:

```
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<publishable key>
```

Then run these, each in its own terminal:

```bash
supabase start
npm run fake-tap
npm run dev
```

Tap cannot send webhooks to localhost, so `fake-tap` plays its part, with buttons for paid, declined, cancelled and timed out.

### Use Tap's real test API locally

Create `supabase/functions/.env` (git ignores it):

```
TAP_SECRET_KEY=<your sk_test_ key>
TAP_API_URL=https://api.tap.company/v2
SITE_URL=http://localhost:3000
```

```bash
supabase functions serve --env-file supabase/functions/.env
```

Tap's webhook still cannot reach localhost. After paying, wait 30 seconds and press **Check again**: the function then asks Tap directly.
Run `supabase functions serve` without `--env-file` to go back to the fake Tap, which the payment tests need.

## Tests

```bash
npm test
```

```bash
node --env-file=.env.local --test tests/payments.test.ts
```

The second one uses the local database and functions. Stop `fake-tap` first, because the test starts its own.

## Go live

1. Create a Supabase project and turn on **anonymous sign-ins** (add a CAPTCHA, or bots can create users).
2. `supabase link`, then `supabase db push --include-seed`, then `supabase functions deploy`.
3. `supabase secrets set TAP_SECRET_KEY=... SITE_URL=https://your-site`. Do not set `TAP_API_URL`.
4. Put the two `NEXT_PUBLIC_` values in Vercel.
5. Pay with a Tap **test** key and test card before using the live key.
