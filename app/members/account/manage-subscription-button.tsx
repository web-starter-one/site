"use client";

import { useState } from "react";
import { track } from "@/lib/tracking/track";

export default function ManageSubscriptionButton() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleClick() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/account/billing-portal", {
        method: "POST",
      });
      const data = (await response.json().catch(() => null)) as {
        url?: string;
        error?: string;
      } | null;
      if (!response.ok || !data?.url) {
        setError(data?.error ?? "Could not open subscription portal.");
        setBusy(false);
        return;
      }
      try {
        track("account_portal_opened");
      } catch {}
      window.location.href = data.url;
    } catch {
      setError("Could not open subscription portal.");
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 flex flex-col gap-2">
      <button
        type="button"
        onClick={handleClick}
        disabled={busy}
        className="inline-flex min-h-12 w-full items-center justify-center rounded-[10px] bg-accent px-5 py-3.5 font-semibold text-accent-ink transition-colors hover:bg-accent-hover disabled:opacity-50 sm:w-auto"
      >
        {busy ? "Opening…" : "Manage subscription"}
      </button>
      {error ? <p className="text-sm text-error">{error}</p> : null}
    </div>
  );
}
