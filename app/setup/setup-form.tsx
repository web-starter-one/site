"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

const ACCENT_BUTTON_CLASS =
  "inline-flex min-h-12 w-full cursor-pointer items-center justify-center rounded-[10px] bg-accent px-5 py-3.5 font-semibold text-accent-ink transition-colors hover:bg-accent-hover active:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-70";

export default function SetupForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const response = await fetch("/api/setup/owner", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = (await response.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;

      if (data?.ok === true) {
        router.push("/setup/email");
        router.refresh();
        return;
      }

      if (data?.error === "invalid_email") {
        setError("Enter a valid email address.");
      } else if (data?.error === "owner_exists") {
        setError("This site already has an admin account. Sign in instead.");
      } else {
        setError("Something went wrong. Please try again.");
      }
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="w-full max-w-[400px] rounded-2xl border border-border bg-surface p-6 sm:p-8">
      <h1 className="mt-6 text-[24px] text-ink">Set up your site</h1>
      <p className="mt-2 text-sm text-muted">
        Enter your email to create your admin account.
      </p>
      <form onSubmit={handleSubmit} className="mt-6 flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="email" className="text-sm font-medium text-ink">
            Email
          </label>
          <input
            id="email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="min-h-12 w-full rounded-[10px] border border-border-strong bg-white px-4 text-base text-ink placeholder-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent"
          />
        </div>
        <button type="submit" disabled={busy} className={`mt-1 ${ACCENT_BUTTON_CLASS}`}>
          {busy ? "Creating your account..." : "Create my account"}
        </button>
      </form>
      {error && <p className="mt-4 text-sm text-error">{error}</p>}
    </div>
  );
}
