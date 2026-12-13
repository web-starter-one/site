"use client";

import { useState, useRef, useEffect, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/browser";
import { track } from "@/lib/tracking/track";
import { kitConfig } from "@/kit.config";
import GoogleSignInButton from "./google-sign-in-button";

type AuthFormProps = {
  redirectTo: string;
  heading?: string;
  subtext?: string;
  callbackError?: string | null;
  initialEmail?: string;
};

type Screen = "form" | "check";

// app/checkout/checkout-added-item.tsx Remove link
const TEXT_LINK_CLASS =
  "cursor-pointer text-sm font-medium text-link underline underline-offset-2 transition-colors hover:text-ink active:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50";

// app/checkout/checkout-payment-panel.tsx Pay now
const ACCENT_BUTTON_CLASS =
  "inline-flex min-h-12 w-full cursor-pointer items-center justify-center rounded-[10px] bg-accent px-5 py-3.5 font-semibold text-accent-ink transition-colors hover:bg-accent-hover active:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-70";

const SIX_DIGITS = /^\d{6,10}$/;

// GoTrue's 60s per-user window, e.g. "For security purposes, you can only
// request this after 57 seconds."
function isEmailCooldownError(message: string) {
  return /for security purposes, you can only request this after/i.test(message);
}

function categorizeLoginError(message?: string | null): string {
  if (!message) return "unknown";
  const lower = message.toLowerCase();
  if (
    lower.includes("cooldown") ||
    lower.includes("security purposes") ||
    lower.includes("rate limit") ||
    lower.includes("too many requests")
  ) {
    return "rate_limited";
  }
  if (
    lower.includes("invalid") &&
    (lower.includes("credential") ||
      lower.includes("password") ||
      lower.includes("login") ||
      lower.includes("grant"))
  ) {
    return "invalid_credentials";
  }
  if (
    lower.includes("token") ||
    lower.includes("otp") ||
    lower.includes("code") ||
    lower.includes("expired")
  ) {
    return "invalid_code";
  }
  if (
    lower.includes("user not found") ||
    lower.includes("signups not allowed") ||
    lower.includes("signup disabled")
  ) {
    return "user_not_found";
  }
  if (
    lower.includes("network") ||
    lower.includes("fetch") ||
    lower.includes("timeout") ||
    lower.includes("connection")
  ) {
    return "network_error";
  }
  return "auth_error";
}

const EMAIL_COOLDOWN_MESSAGE =
  "Please wait a moment before requesting another email.";
const RESET_SENT_MESSAGE = "We've sent a password reset link to your email.";

// Returning-member sign-in. New email accounts are created at checkout,
// not here — an empty members area with no purchase is not a path we
// offer.
export default function AuthForm({
  redirectTo,
  heading = "Log in",
  subtext,
  callbackError = null,
  initialEmail = "",
}: AuthFormProps) {
  const router = useRouter();
  const supabase = createClient();

  const [screen, setScreen] = useState<Screen>("form");
  const [email, setEmail] = useState(initialEmail);
  const [credential, setCredential] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(callbackError);
  const [info, setInfo] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const emailInputRef = useRef<HTMLInputElement>(null);
  const credentialInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      track("login_viewed");
    } catch {}
    if (callbackError) {
      try {
        track("login_failed", {
          method: "magic_link",
          reason: "callback_failed",
        });
      } catch {}
    }
  }, [callbackError]);

  useEffect(() => {
    if (screen === "form") {
      emailInputRef.current?.focus();
    } else if (screen === "check") {
      credentialInputRef.current?.focus();
    }
  }, [screen]);

  async function handleGoogleSignIn() {
    setError(null);
    setInfo(null);
    setNotice(null);
    try {
      track("login_attempted", { method: "google" });
    } catch {}
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(
          redirectTo
        )}`,
      },
    });
    if (error) {
      try {
        track("login_failed", {
          method: "google",
          reason: categorizeLoginError(error.message),
        });
      } catch {}
      setError(error.message);
    }
  }

  async function handleEmailSignIn(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setInfo(null);
    setNotice(null);
    setBusy(true);
    try {
      track("login_attempted", { method: "magic_link" });
    } catch {}
    try {
      const response = await fetch("/api/auth/email-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const payload = (await response.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;
      setBusy(false);
      if (payload?.ok === true) {
        setCredential("");
        setScreen("check");
        return;
      }
      try {
        track("login_failed", {
          method: "magic_link",
          reason: typeof payload?.error === "string" ? payload.error : "failed",
        });
      } catch {}
      if (payload?.error === "cooldown") {
        setNotice(EMAIL_COOLDOWN_MESSAGE);
      } else {
        setError("Something went wrong. Please try again.");
      }
    } catch {
      setBusy(false);
      try {
        track("login_failed", {
          method: "magic_link",
          reason: "failed",
        });
      } catch {}
      setError("Something went wrong. Please try again.");
    }
  }

  async function handleCheckSignIn(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setInfo(null);
    setNotice(null);
    setBusy(true);

    const value = credential;
    const isCode = SIX_DIGITS.test(value);
    const method = isCode ? "code" : "password";

    try {
      track("login_attempted", { method });
    } catch {}

    if (isCode) {
      const otp = await supabase.auth.verifyOtp({
        email,
        token: value,
        type: "email",
      });
      if (!otp.error) {
        try {
          track("login_succeeded", { method: "code" });
        } catch {}
        setBusy(false);
        router.push(redirectTo);
        router.refresh();
        return;
      }
    }

    const { error } = await supabase.auth.signInWithPassword({
      email,
      password: value,
    });
    setBusy(false);
    if (error) {
      try {
        track("login_failed", {
          method,
          reason: categorizeLoginError(error.message),
        });
      } catch {}
      setError(error.message);
      return;
    }
    try {
      track("login_succeeded", { method: isCode ? "password" : "password" });
    } catch {}
    router.push(redirectTo);
    router.refresh();
  }

  async function handleResend() {
    setError(null);
    setInfo(null);
    setNotice(null);
    setBusy(true);
    try {
      track("login_attempted", { method: "magic_link" });
    } catch {}
    try {
      const response = await fetch("/api/auth/email-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const payload = (await response.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;
      setBusy(false);
      if (payload?.ok === true) {
        return;
      }
      try {
        track("login_failed", {
          method: "magic_link",
          reason: typeof payload?.error === "string" ? payload.error : "failed",
        });
      } catch {}
      if (payload?.error === "cooldown") {
        setNotice(EMAIL_COOLDOWN_MESSAGE);
      } else {
        setError("Something went wrong. Please try again.");
      }
    } catch {
      setBusy(false);
      try {
        track("login_failed", {
          method: "magic_link",
          reason: "failed",
        });
      } catch {}
      setError("Something went wrong. Please try again.");
    }
  }

  async function handleForgot() {
    setError(null);
    setInfo(null);
    setNotice(null);
    setBusy(true);
    try {
      track("account_reset_requested");
    } catch {}
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/auth/confirm?next=${encodeURIComponent(redirectTo)}`,
    });
    setBusy(false);
    if (error) {
      if (isEmailCooldownError(error.message)) {
        setNotice(EMAIL_COOLDOWN_MESSAGE);
        return;
      }
      setError(error.message);
      return;
    }
    setInfo(RESET_SENT_MESSAGE);
  }

  function goToForm() {
    setError(null);
    setInfo(null);
    setNotice(null);
    setScreen("form");
  }

  return (
    <div className="w-full max-w-[400px] rounded-2xl border border-border bg-surface p-6 sm:p-8">
      <div className="flex items-center gap-2">
        <span className="font-heading text-base font-bold text-ink">
          {kitConfig.siteName}
        </span>
      </div>

      {screen === "form" ? (
        <>
          <h1 className="mt-6 text-[24px] text-ink">{heading}</h1>
          {subtext && <p className="mt-2 text-sm text-muted">{subtext}</p>}

          {kitConfig.googleSignIn ? (
            <>
              <div className="mt-6">
                <GoogleSignInButton onClick={handleGoogleSignIn} />
              </div>

              <div className="my-6 flex items-center gap-3 text-xs text-muted">
                <div className="h-px flex-1 bg-border" />
                or
                <div className="h-px flex-1 bg-border" />
              </div>
            </>
          ) : null}

          <form
            onSubmit={handleEmailSignIn}
            className={kitConfig.googleSignIn ? "flex flex-col gap-4" : "mt-6 flex flex-col gap-4"}
          >
            <div className="flex flex-col gap-1.5">
              <label htmlFor="email" className="text-sm font-medium text-ink">
                Email
              </label>
              <input
                ref={emailInputRef}
                autoFocus
                id="email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="min-h-12 w-full rounded-[10px] border border-border-strong bg-white px-4 text-base text-ink placeholder-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent"
              />
            </div>

            <button type="submit" disabled={busy} className={`mt-1 ${ACCENT_BUTTON_CLASS}`}>
              {busy ? "Signing in…" : "Sign in"}
            </button>
          </form>
        </>
      ) : null}

      {screen === "check" ? (
        <>
          <h1 className="mt-6 text-[24px] text-ink">Check your email</h1>
          <p className="mt-2 text-sm text-muted">
            We&apos;ve sent a one-time code to{" "}
            <span className="text-sm font-medium text-ink">{email}</span> (
            <button type="button" onClick={goToForm} className={TEXT_LINK_CLASS}>
              edit
            </button>
            ). Enter the code or use your password to log in.
          </p>

          <div className="my-6 h-px w-full bg-border" />

          <form onSubmit={handleCheckSignIn} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="credential" className="text-sm font-medium text-ink">
                Enter your password or 6-digit code
              </label>
              <div className="relative">
                <input
                  ref={credentialInputRef}
                  autoFocus
                  id="credential"
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={6}
                  autoComplete="current-password"
                  value={credential}
                  onChange={(event) => setCredential(event.target.value)}
                  className="min-h-12 w-full rounded-[10px] border border-border-strong bg-white px-4 pr-16 text-base text-ink placeholder-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent"
                />
                <button
                  type="button"
                  onClick={() => {
                    setShowPassword((value) => !value);
                    credentialInputRef.current?.focus();
                  }}
                  className="absolute inset-y-0 right-0 cursor-pointer px-4 text-sm font-medium text-muted transition-colors hover:text-ink active:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
            </div>

            <button type="submit" disabled={busy} className={ACCENT_BUTTON_CLASS}>
              {busy ? "Signing in…" : "Sign in"}
            </button>
          </form>

          <p className="mt-4 text-sm text-muted">
            Didn&apos;t get the code?{" "}
            <button
              type="button"
              onClick={handleResend}
              disabled={busy}
              className={TEXT_LINK_CLASS}
            >
              Resend it
            </button>
          </p>
          <p className="mt-2 text-sm">
            <button
              type="button"
              onClick={handleForgot}
              disabled={busy}
              className={TEXT_LINK_CLASS}
            >
              Forgot Password?
            </button>
          </p>
        </>
      ) : null}

      {info && <p className="mt-4 text-sm text-success">{info}</p>}
      {notice && <p className="mt-4 text-sm text-muted">{notice}</p>}
      {error && <p className="mt-4 text-sm text-error">{error}</p>}
    </div>
  );
}
