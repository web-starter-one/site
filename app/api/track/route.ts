import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  UTM_COOKIE,
  VISITOR_ID_COOKIE,
  FIRST_TOUCH_REFERRER_COOKIE,
  SESSION_ID_COOKIE,
  SESSION_STARTED_COOKIE,
  SALES_PAGE_VERSION_COOKIE,
  SALES_PAGE_VERSION_MAX_AGE,
  SESSION_ID_MAX_AGE,
  cookieOptions,
  type UtmParams,
} from "@/lib/tracking/cookies";
import { DEFAULT_SALES_PAGE_VERSION_STAMP } from "@/lib/sales-pages/versions";
import { CLIENT_TRACKABLE_EVENT_NAMES, type EventName } from "@/lib/tracking/events";
import { recordEvent } from "@/lib/tracking/record";
import {
  resolveAnalyticsTestContext,
  stampTestTrafficCookie,
} from "@/lib/tracking/test-context";

export const runtime = "nodejs";

// The only way a browser can ever get something into public.events —
// that table is locked to the service role (see
// supabase/migrations/0001_foundation.sql and 0003_fix_table_grants.sql),
// so this route validates the request, derives everything trustworthy
// (visitor id, UTM attribution, logged-in customer id) from the
// request's own cookies/session — never from anything the caller
// claims — and inserts using the admin client.
export async function POST(request: Request) {
  let body: Record<string, unknown> | null = null;
  try {
    const text = await request.text();
    if (text) {
      body = JSON.parse(text);
    }
  } catch {
    body = null;
  }

  const eventName = typeof body?.event_name === "string" ? body.event_name : null;

  if (!eventName || !CLIENT_TRACKABLE_EVENT_NAMES.has(eventName as EventName)) {
    return NextResponse.json({ error: "Invalid event name" }, { status: 400 });
  }

  const pagePath =
    typeof body?.page_path === "string" ? body.page_path.slice(0, 2048) : null;
  const metadata: Record<string, unknown> =
    body?.metadata && typeof body.metadata === "object" && !Array.isArray(body.metadata)
      ? { ...body.metadata }
      : {};

  const cookieStore = await cookies();
  let visitorId = cookieStore.get(VISITOR_ID_COOKIE)?.value;

  if (!visitorId) {
    // If somehow missing (e.g. strict direct beacon), generate one so
    // events are never dropped or rejected.
    visitorId = crypto.randomUUID();
  }

  const userAgent = request.headers.get("user-agent");
  if (userAgent) {
    metadata.user_agent = userAgent;
  }

  const firstTouchReferrer = cookieStore.get(FIRST_TOUCH_REFERRER_COOKIE)?.value ?? "";
  metadata.first_touch_referrer = firstTouchReferrer;

  let sessionId = cookieStore.get(SESSION_ID_COOKIE)?.value;
  if (!sessionId || sessionId.trim() === "") {
    sessionId = crypto.randomUUID();
  }
  metadata.session_id = sessionId;

  let utm: UtmParams = {};
  const rawUtm = cookieStore.get(UTM_COOKIE)?.value;
  if (rawUtm) {
    try {
      utm = JSON.parse(rawUtm);
    } catch {
      utm = {};
    }
  }

  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  const customerId = userData.user?.id ?? null;
  const testCtx = await resolveAnalyticsTestContext({ customerId });

  const admin = createAdminClient();

  const salesPageVersion =
    cookieStore.get(SALES_PAGE_VERSION_COOKIE)?.value?.trim() ||
    DEFAULT_SALES_PAGE_VERSION_STAMP;
  metadata.sales_page_version = salesPageVersion;

  // session_started: fired once per new kit_sid on the first page_view of that session,
  // with landing path, first-touch referrer, UTMs and Meta IDs from kit_utm.
  const sessionStartedFor = cookieStore.get(SESSION_STARTED_COOKIE)?.value;
  if (eventName === "page_view" && sessionStartedFor !== sessionId) {
    try {
      await recordEvent(admin, {
        eventName: "session_started",
        visitorId,
        pagePath,
        customerId,
        utm,
        salesPageVersion,
        referrer: firstTouchReferrer || request.headers.get("referer"),
        metadata: {
          user_agent: userAgent ?? null,
          first_touch_referrer: firstTouchReferrer,
          session_id: sessionId,
          landing_path: pagePath,
          sales_page_version: salesPageVersion,
          ...utm,
        },
      });
    } catch (err) {
      console.error("Failed to record session_started event:", err);
    }
  }

  const FLOW_STAMPED_EVENTS = new Set([
    "bump_viewed",
    "bump_added",
    "bump_removed",
    "upsell_viewed",
    "upsell_accepted",
    "upsell_declined",
  ]);

  if (FLOW_STAMPED_EVENTS.has(eventName)) {
    let offerFlow =
      typeof metadata.offer_flow === "string" ? metadata.offer_flow : null;

    if (!offerFlow) {
      const csId =
        typeof metadata.checkout_session_id === "string" &&
        metadata.checkout_session_id
          ? metadata.checkout_session_id
          : typeof metadata.session_id === "string" &&
            metadata.session_id.startsWith("cs_")
            ? metadata.session_id
            : null;

      if (csId) {
        try {
          const { data: attr } = await admin
            .from("checkout_attribution")
            .select("offer_flow")
            .eq("stripe_checkout_session_id", csId)
            .maybeSingle();
          if (attr?.offer_flow) {
            offerFlow = attr.offer_flow;
          }
        } catch {}
      } else if (customerId) {
        try {
          const { data: attr } = await admin
            .from("checkout_attribution")
            .select("offer_flow")
            .eq("customer_id", customerId)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();
          if (attr?.offer_flow) {
            offerFlow = attr.offer_flow;
          }
        } catch {}
      }
    }

    metadata.offer_flow = offerFlow || "flow_1";
  }

  await recordEvent(admin, {
    eventName: eventName as EventName,
    visitorId,
    pagePath,
    customerId,
    utm,
    salesPageVersion,
    referrer: request.headers.get("referer"),
    metadata,
  });

  const response = NextResponse.json({ recorded: true });

  // Refresh or set cookies
  const options = cookieOptions();
  response.cookies.set(SESSION_ID_COOKIE, sessionId, {
    ...options,
    maxAge: SESSION_ID_MAX_AGE,
  });
  response.cookies.set(SALES_PAGE_VERSION_COOKIE, salesPageVersion, {
    ...options,
    maxAge: SALES_PAGE_VERSION_MAX_AGE,
  });
  if (eventName === "page_view" || sessionStartedFor !== sessionId) {
    response.cookies.set(SESSION_STARTED_COOKIE, sessionId, {
      ...options,
      maxAge: SESSION_ID_MAX_AGE,
    });
  }

  if (testCtx.shouldSetCookie) {
    stampTestTrafficCookie(response);
  }
  return response;
}
