"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

const ACCENT_BUTTON_CLASS =
  "inline-flex min-h-12 w-full cursor-pointer items-center justify-center rounded-[10px] bg-accent px-5 py-3.5 font-semibold text-accent-ink transition-colors hover:bg-accent-hover active:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-70";

const TEXT_LINK_CLASS =
  "cursor-pointer text-sm font-medium text-link underline underline-offset-2 transition-colors hover:text-ink active:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50";

export default function EmailStepForm({ email }: { email: string }) {
  const router = useRouter();
  const started = useRef(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(true);
  const [resendDisabled, setResendDisabled] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function holdResend() {
    setResendDisabled(true);
    window.setTimeout(() => setResendDisabled(false), 60_000);
  }

  async function sendCode(isFirst: boolean) {
    if (!isFirst) {
      setBusy(true);
      setError(null);
    }
    try {
      const response = await fetch("/api/setup/email/send", { method: "POST" });
      const data = (await response.json().catch(() => null)) as {
        ok?: boolean;
        confirmed?: boolean;
        error?: string;
      } | null;
      if (data?.confirmed === true) {
        router.push("/members");
        router.refresh();
        return;
      }
      if (data?.ok === true || data?.error === "cooldown" || response.status === 429) {
        holdResend();
        return;
      }
      setError("Something went wrong. Please try again.");
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void sendCode(true);
    // The first send runs once when the step first shows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleFinish(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const response = await fetch("/api/setup/email/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const data = (await response.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;
      if (data?.ok === true) {
        router.push("/members");
        router.refresh();
        return;
      }
      if (data?.error === "wrong_code") {
        setError("Incorrect code. Please try again.");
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
      <h1 className="mt-6 text-[24px] text-ink">Confirm your email</h1>
      <p className="mt-2 text-sm text-muted">
        Enter the code sent to{" "}
        <span className="text-sm font-medium text-ink">{email}</span>.
      </p>
      <form onSubmit={handleFinish} className="mt-6 flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="code" className="text-sm font-medium text-ink">
            Code
          </label>
          <input
            id="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            onChange={(event) => setCode(event.target.value)}
            className="min-h-12 w-full rounded-[10px] border border-border-strong bg-white px-4 text-base text-ink placeholder-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent"
          />
        </div>
        <button type="submit" disabled={busy} className={`mt-1 ${ACCENT_BUTTON_CLASS}`}>
          Finish
        </button>
      </form>
      <button
        type="button"
        onClick={() => void sendCode(false)}
        disabled={busy || resendDisabled}
        className={`mt-4 ${TEXT_LINK_CLASS}`}
      >
        Send a new code
      </button>
      {error && <p className="mt-4 text-sm text-error">{error}</p>}
    </div>
  );
}
