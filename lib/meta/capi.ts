import { createHash } from "node:crypto";
import { getMetaPixelId } from "@/lib/meta/config";
import { buildFbcFromFbclid } from "@/lib/meta/fbc";

export type CapiUserData = {
  email?: string | null;
  /** customers.id — hashed as external_id. */
  customerId?: string | null;
  /** customers.display_name — first word → fn, remainder → ln. */
  displayName?: string | null;
  fbp?: string | null;
  fbc?: string | null;
  /** Raw fbclid — used to build fbc when fbc is absent. */
  fbclid?: string | null;
  /** Attribution row created_at — unix seconds for constructed fbc. */
  fbcCreationTime?: Date | string | null;
  clientIpAddress?: string | null;
  clientUserAgent?: string | null;
};

export type CapiEventInput = {
  eventName: string;
  eventTime: Date | number;
  eventId: string;
  eventSourceUrl: string;
  userData: CapiUserData;
  customData?: {
    value?: number;
    currency?: string;
    [key: string]: unknown;
  };
};

function sha256Normalized(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

/** Meta email hash: trim + lowercase, then SHA-256 hex. */
export function hashEmailForCapi(email: string | null | undefined): string | null {
  if (!email) return null;
  const normalized = email.trim().toLowerCase();
  if (!normalized) return null;
  return sha256Normalized(normalized);
}

function hashCapiPii(value: string | null | undefined): string | null {
  if (!value) return null;
  const normalized = value.trim().toLowerCase();
  if (!normalized) return null;
  return sha256Normalized(normalized);
}

/** Letters/marks/digits/spaces kept; punctuation and symbols stripped (Meta name rules). */
function stripPunctuationForNameHash(value: string): string {
  return value.replace(/[\p{P}\p{S}]+/gu, "");
}

function hashCapiName(value: string | null | undefined): string | null {
  if (!value) return null;
  const normalized = stripPunctuationForNameHash(value).trim().toLowerCase();
  if (!normalized) return null;
  return sha256Normalized(normalized);
}

/** First word → fn, rest → ln. Empty parts omitted. */
export function splitDisplayNameForCapi(displayName: string | null | undefined): {
  fn: string | null;
  ln: string | null;
} {
  const trimmed = displayName?.trim() ?? "";
  if (!trimmed) return { fn: null, ln: null };
  const space = trimmed.indexOf(" ");
  if (space === -1) return { fn: trimmed, ln: null };
  const fn = trimmed.slice(0, space).trim();
  const ln = trimmed.slice(space + 1).trim();
  return { fn: fn || null, ln: ln || null };
}

/**
 * Prefer stored _fbc; else build fb.1.<unix_ms>.<fbclid> from raw fbclid +
 * attribution created time. Creation time is Unix milliseconds (CAPI spec).
 * fbclid is never modified.
 */
export function resolveFbc(input: {
  fbc?: string | null;
  fbclid?: string | null;
  fbcCreationTime?: Date | string | null;
}): string | null {
  const fbc = input.fbc?.trim();
  if (fbc) return fbc;

  return buildFbcFromFbclid(input.fbclid ?? "", input.fbcCreationTime);
}

export function getSiteOrigin(): string {
  const explicit =
    process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
    process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (explicit) return explicit.replace(/\/$/, "");

  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (vercel) return `https://${vercel.replace(/^https?:\/\//, "")}`;

  if (process.env.VERCEL_URL?.trim()) {
    return `https://${process.env.VERCEL_URL.trim().replace(/^https?:\/\//, "")}`;
  }

  return "http://localhost:3000";
}

function buildUserData(userData: CapiUserData): Record<string, string> {
  const out: Record<string, string> = {};

  const em = hashEmailForCapi(userData.email);
  if (em) out.em = em;

  const externalId = hashCapiPii(userData.customerId);
  if (externalId) out.external_id = externalId;

  const { fn, ln } = splitDisplayNameForCapi(userData.displayName);
  const fnHash = hashCapiName(fn);
  if (fnHash) out.fn = fnHash;
  const lnHash = hashCapiName(ln);
  if (lnHash) out.ln = lnHash;

  const fbp = userData.fbp?.trim();
  if (fbp) out.fbp = fbp;

  const fbc = resolveFbc({
    fbc: userData.fbc,
    fbclid: userData.fbclid,
    fbcCreationTime: userData.fbcCreationTime,
  });
  if (fbc) out.fbc = fbc;

  const ip = userData.clientIpAddress?.trim();
  if (ip) out.client_ip_address = ip;

  const ua = userData.clientUserAgent?.trim();
  if (ua) out.client_user_agent = ua;

  return out;
}

function eventTimeUnix(eventTime: Date | number): number {
  if (typeof eventTime === "number") {
    return eventTime > 1e12 ? Math.floor(eventTime / 1000) : Math.floor(eventTime);
  }
  return Math.floor(eventTime.getTime() / 1000);
}

export type CapiSendResult = {
  ok: boolean;
  /** Raw response body from Meta (or null if no request was made). */
  rawBody: string | null;
  eventsReceived: number;
  fbtraceId: string | null;
};

/**
 * Post one or more events to Meta Conversions API.
 * No-op (ok:false) when pixel id or access token is unset.
 * Never throws — logs and returns ok:false on failure.
 *
 * Success requires a parsed JSON body with events_received >= 1.
 * HTTP 200 alone is not enough (releases Purchase claim on ok:false).
 */
export async function sendCapiEvents(
  events: CapiEventInput[]
): Promise<CapiSendResult> {
  const empty: CapiSendResult = {
    ok: false,
    rawBody: null,
    eventsReceived: 0,
    fbtraceId: null,
  };

  const pixelId = getMetaPixelId();
  const accessToken = process.env.META_CAPI_ACCESS_TOKEN?.trim();
  if (!pixelId || !accessToken || events.length === 0) return empty;

  const payload: Record<string, unknown> = {
    data: events.map((event) => {
      const row: Record<string, unknown> = {
        event_name: event.eventName,
        event_time: eventTimeUnix(event.eventTime),
        event_id: event.eventId,
        action_source: "website",
        event_source_url: event.eventSourceUrl,
        user_data: buildUserData(event.userData),
      };
      if (event.customData && Object.keys(event.customData).length > 0) {
        row.custom_data = event.customData;
      }
      return row;
    }),
  };

  // TOP-LEVEL sibling of `data` per Meta Conversions API — not nested
  // in the event object, not a query string param.
  const testCode = process.env.META_CAPI_TEST_EVENT_CODE?.trim();
  if (testCode) payload.test_event_code = testCode;

  const url = `https://graph.facebook.com/v21.0/${encodeURIComponent(pixelId)}/events?access_token=${encodeURIComponent(accessToken)}`;
  const names = events.map((e) => e.eventName).join(",");

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    const rawBody = await res.text().catch(() => "");
    type MetaCapiResponse = {
      events_received?: unknown;
      fbtrace_id?: unknown;
      error?: unknown;
      messages?: unknown;
    };
    let parsed: MetaCapiResponse | null = null;
    try {
      parsed = rawBody ? (JSON.parse(rawBody) as MetaCapiResponse) : null;
    } catch {
      parsed = null;
    }

    const eventsReceived =
      typeof parsed?.events_received === "number" ? parsed.events_received : 0;
    const fbtraceId =
      typeof parsed?.fbtrace_id === "string" ? parsed.fbtrace_id : null;

    if (!res.ok) {
      console.error(
        `meta CAPI: HTTP ${res.status} for ${names}:`,
        rawBody.slice(0, 2000)
      );
      return { ok: false, rawBody, eventsReceived, fbtraceId };
    }

    console.info(
      `meta CAPI: send ok for ${names}; events_received=${eventsReceived}; fbtrace_id=${fbtraceId ?? "none"}; test_event_code=${testCode ? "set" : "unset"}`
    );

    if (eventsReceived < 1) {
      console.error(
        `meta CAPI: treating as failure (events_received < 1) for ${names}:`,
        rawBody.slice(0, 2000)
      );
      return { ok: false, rawBody, eventsReceived, fbtraceId };
    }

    return { ok: true, rawBody, eventsReceived, fbtraceId };
  } catch (err) {
    console.error("meta CAPI: request failed:", err);
    return empty;
  }
}

export function clientHintsFromRequest(request: Request): {
  clientIpAddress: string | null;
  clientUserAgent: string | null;
} {
  const forwarded = request.headers.get("x-forwarded-for");
  const clientIpAddress =
    forwarded?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip")?.trim() ||
    null;
  const clientUserAgent = request.headers.get("user-agent");
  return { clientIpAddress, clientUserAgent };
}
