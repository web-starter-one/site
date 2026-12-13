import type { NextRequest, NextResponse } from "next/server";
import { buildFbcFromFbclid } from "@/lib/meta/fbc";
import {
  DEFAULT_SALES_PAGE_VERSION_STAMP,
  getSalesPageVersionByStamp,
} from "@/lib/sales-pages/versions";

// Both cookies are httpOnly — only server code (proxy.ts, Route
// Handlers) ever reads or writes them. The browser never needs to see
// the raw values; it just calls /api/track and the server figures out
// who's asking from the request's own cookies.
export const VISITOR_ID_COOKIE = "kit_vid";
export const UTM_COOKIE = "kit_utm";
export const FIRST_TOUCH_REFERRER_COOKIE = "kit_ref";
export const SESSION_ID_COOKIE = "kit_sid";
export const SESSION_STARTED_COOKIE = "kit_sstart";
export const SALES_PAGE_VERSION_COOKIE = "kit_spv";
export const SALES_PAGE_ADMIN_PREVIEW_COOKIE = "kit_spv_preview";
/** Client-readable: V2 sticky buy bar already revealed (30 days). */
export const V2_STICKY_BAR_REVEALED_COOKIE = "kit_spv2_sticky_revealed";
export const META_FBC_COOKIE = "_fbc";
export const FBC_MAX_AGE = 60 * 60 * 24 * 90; // 90 days

// Long-lived — the whole point is a visitor id that's stable across
// return visits, not just one browsing session.
export const VISITOR_ID_MAX_AGE = 60 * 60 * 24 * 365 * 2; // 2 years

// A practical, simple attribution window: UTM params captured on
// landing keep tagging this visitor's events for 30 days, even across
// separate visits, without living forever.
export const UTM_MAX_AGE = 60 * 60 * 24 * 30; // 30 days

// Sales page version stamp cookie lifetime (30 days, refreshed on sales page render).
export const SALES_PAGE_VERSION_MAX_AGE = 60 * 60 * 24 * 30; // 30 days

// Session idle timeout — regenerated after 30 minutes of inactivity.
export const SESSION_ID_MAX_AGE = 60 * 30; // 30 minutes

export const UTM_PARAM_NAMES = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
] as const;

/** Meta Marketing API object IDs from the ad URL template. */
export const META_AD_ID_PARAM_NAMES = [
  "campaign_id",
  "adset_id",
  "ad_id",
] as const;

/** URL params stored in kit_utm — UTMs, fbclid, and Meta ad object IDs. */
export const ATTRIBUTION_PARAM_NAMES = [
  ...UTM_PARAM_NAMES,
  "fbclid",
  ...META_AD_ID_PARAM_NAMES,
] as const;

export type UtmParamName = (typeof UTM_PARAM_NAMES)[number];
export type MetaAdIdParamName = (typeof META_AD_ID_PARAM_NAMES)[number];
export type AttributionParamName = (typeof ATTRIBUTION_PARAM_NAMES)[number];
/** Cookie / attribution blob (UTMs + fbclid + Meta ad IDs). */
export type UtmParams = Partial<Record<AttributionParamName, string>>;

export function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
  };
}

/** Host-only on localhost/IPs; otherwise `.` + host without www so apex and www share. */
function apexCookieDomain(hostname: string): string | undefined {
  const host = hostname.trim().toLowerCase().replace(/:\d+$/, "");
  if (!host || host === "localhost" || host.endsWith(".localhost")) {
    return undefined;
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":")) {
    return undefined;
  }
  const withoutWww = host.replace(/^www\./, "");
  if (!withoutWww) return undefined;
  return `.${withoutWww}`;
}

function existingFbclidFromUtmCookie(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { fbclid?: unknown };
    return typeof parsed.fbclid === "string" && parsed.fbclid.length > 0
      ? parsed.fbclid
      : null;
  } catch {
    return null;
  }
}

// Called from proxy.ts on every request (page loads and API calls
// alike). Tasks:
//   1. Give every visitor a stable id (kit_vid) from their very first request.
//   2. Record the first-touch document referrer (kit_ref) once per visitor.
//   3. Maintain a 30-minute idle session id (kit_sid), refreshed on each request.
//   4. Capture UTM/Meta parameters (kit_utm) for the attribution window.
export function ensureTrackingCookies(
  request: NextRequest,
  response: NextResponse
) {
  try {
    const options = cookieOptions();

    // 1. Stable visitor id (kit_vid)
    let vid = request.cookies.get(VISITOR_ID_COOKIE)?.value;
    if (!vid) {
      vid = crypto.randomUUID();
      request.cookies.set(VISITOR_ID_COOKIE, vid);
      response.cookies.set(VISITOR_ID_COOKIE, vid, {
        ...options,
        maxAge: VISITOR_ID_MAX_AGE,
      });
    }

    // 2. First-touch document referrer (kit_ref)
    if (!request.cookies.get(FIRST_TOUCH_REFERRER_COOKIE)) {
      const ref = request.headers.get("referer") ?? "";
      request.cookies.set(FIRST_TOUCH_REFERRER_COOKIE, ref);
      response.cookies.set(FIRST_TOUCH_REFERRER_COOKIE, ref, {
        ...options,
        maxAge: VISITOR_ID_MAX_AGE,
      });
    }

    // 3. Session id (kit_sid) — regenerated after 30 min idle, refreshed on every request
    let sid = request.cookies.get(SESSION_ID_COOKIE)?.value;
    if (!sid || sid.trim() === "") {
      sid = crypto.randomUUID();
      request.cookies.set(SESSION_ID_COOKIE, sid);
    }
    response.cookies.set(SESSION_ID_COOKIE, sid, {
      ...options,
      maxAge: SESSION_ID_MAX_AGE,
    });

    // 4. UTM / Meta ad attribution
    const utm: UtmParams = {};
    let hasAttribution = false;
    for (const key of ATTRIBUTION_PARAM_NAMES) {
      const value = request.nextUrl.searchParams.get(key);
      if (value) {
        utm[key] = value;
        hasAttribution = true;
      }
    }

    if (hasAttribution) {
      if (!utm.fbclid) {
        const priorFbclid = existingFbclidFromUtmCookie(
          request.cookies.get(UTM_COOKIE)?.value
        );
        if (priorFbclid) utm.fbclid = priorFbclid;
      }
      const serialized = JSON.stringify(utm);
      request.cookies.set(UTM_COOKIE, serialized);
      response.cookies.set(UTM_COOKIE, serialized, {
        ...options,
        maxAge: UTM_MAX_AGE,
      });
    }

    // 5. Meta _fbc — set once from URL fbclid when the cookie is absent.
    const urlFbclid = request.nextUrl.searchParams.get("fbclid");
    if (urlFbclid && !request.cookies.get(META_FBC_COOKIE)?.value?.trim()) {
      const fbc = buildFbcFromFbclid(urlFbclid);
      if (fbc) {
        const domain = apexCookieDomain(request.nextUrl.hostname);
        const fbcOptions = {
          ...options,
          httpOnly: false,
          maxAge: FBC_MAX_AGE,
          ...(domain ? { domain } : {}),
        };
        request.cookies.set(META_FBC_COOKIE, fbc);
        response.cookies.set(META_FBC_COOKIE, fbc, fbcOptions);
      }
    }

    // 6. Sales page version stamp:
    // When a sales page renders, refresh the stamp cookie (30-day lifetime).
    // If an admin has a preview cookie set, use that version; otherwise use the default/active version.
    const isSalesPage =
      request.nextUrl.pathname === "/" ||
      request.nextUrl.pathname === "/milk-foaming-secret";

    if (isSalesPage) {
      const previewCookie = request.cookies.get(SALES_PAGE_ADMIN_PREVIEW_COOKIE)?.value;
      const validPreview = previewCookie && getSalesPageVersionByStamp(previewCookie);
      const stamp = validPreview ? validPreview.stamp : DEFAULT_SALES_PAGE_VERSION_STAMP;

      request.cookies.set(SALES_PAGE_VERSION_COOKIE, stamp);
      response.cookies.set(SALES_PAGE_VERSION_COOKIE, stamp, {
        ...options,
        maxAge: SALES_PAGE_VERSION_MAX_AGE,
      });
    } else if (!request.cookies.get(SALES_PAGE_VERSION_COOKIE)?.value?.trim()) {
      request.cookies.set(SALES_PAGE_VERSION_COOKIE, DEFAULT_SALES_PAGE_VERSION_STAMP);
      response.cookies.set(SALES_PAGE_VERSION_COOKIE, DEFAULT_SALES_PAGE_VERSION_STAMP, {
        ...options,
        maxAge: SALES_PAGE_VERSION_MAX_AGE,
      });
    }
  } catch (err) {
    console.error("ensureTrackingCookies error:", err);
  }
}
