"use client";

import { useState, type FormEvent } from "react";
import { signIn } from "@/lib/admin";

export function AdminSignIn({ onSignedIn }: { onSignedIn: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      if (await signIn(String(form.get("email")).trim(), String(form.get("password")))) return await onSignedIn();
      setError("Wrong email or password, or this account is not an admin.");
    } catch (cause) {
      console.error(cause);
      setError("We could not sign you in. Try again in a moment.");
    }
    setBusy(false);
  }

  const input = "min-h-12 rounded border border-ink/50 bg-white px-3 text-base";
  return (
    <form onSubmit={submit} className="flex w-full max-w-lg flex-col gap-4">
      <label className="flex flex-col gap-1">
        Email
        <input name="email" type="email" autoComplete="username" required className={input} />
      </label>
      <label className="flex flex-col gap-1">
        Password
        <input name="password" type="password" autoComplete="current-password" required className={input} />
      </label>
      {error && <p role="alert" className="text-danger">{error}</p>}
      <button disabled={busy} className="button">{busy ? "Signing in…" : "Sign in"}</button>
    </form>
  );
}
