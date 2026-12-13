"use client";

import { useState } from "react";

export default function SendWelcomeTestButton() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [ok, setOk] = useState<boolean | null>(null);

  async function onSend() {
    setBusy(true);
    setMessage(null);
    setOk(null);
    try {
      const res = await fetch("/api/admin/email/welcome-test", {
        method: "POST",
      });
      const body = (await res.json().catch(() => null)) as {
        error?: string;
      } | null;
      if (!res.ok) {
        setOk(false);
        setMessage(body?.error ?? "Could not send the test email.");
        return;
      }
      setOk(true);
      setMessage("Sent. Check your inbox.");
    } catch {
      setOk(false);
      setMessage("Could not send the test email.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        onClick={onSend}
        disabled={busy}
        className="flex min-h-12 w-full cursor-pointer items-center justify-center rounded-[10px] bg-accent px-5 py-3.5 text-base font-semibold text-accent-ink transition-colors hover:bg-accent-hover active:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-default disabled:opacity-40 sm:w-auto"
      >
        {busy ? "Sending..." : "Send me a test"}
      </button>
      {message ? (
        <p className={`text-base ${ok ? "text-success" : "text-error"}`}>
          {message}
        </p>
      ) : null}
    </div>
  );
}
