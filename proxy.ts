import { type NextRequest } from "next/server";
import { syncAdminDataModeCookie } from "@/lib/admin/resolve-data-mode";
import { syncAdminIncludeTestCookie } from "@/lib/admin/include-test";
import { updateSession } from "@/lib/supabase/session";
import { ensureTrackingCookies } from "@/lib/tracking/cookies";

// Next.js 16 renamed middleware.ts to proxy.ts. This runs on every request
// (except static assets, per the matcher below) to keep the Supabase auth
// session refreshed and its cookies in sync, and to make sure every
// visitor has a stable first-party tracking id (and captured UTM
// attribution, if any) from their very first request — it does not do
// route protection; individual pages (e.g. /members) handle that
// themselves.
export async function proxy(request: NextRequest) {
  // Stamp the path (+ query string) actually being requested onto a
  // request header before updateSession()'s own NextResponse.next({
  // request }) forwards it downstream — this is what lets
  // lib/auth/redirect.ts's redirectToLogin() send a signed-out visitor
  // back to /login?next=<where they were going> from any server-side
  // guard, without every page having to know and pass its own path.
  request.headers.set(
    "x-invoke-path",
    request.nextUrl.pathname + request.nextUrl.search
  );

  const response = await updateSession(request);
  try {
    ensureTrackingCookies(request, response);
  } catch (err) {
    console.error("proxy tracking cookies error:", err);
  }
  // Explicit ?data=live|dummy on an /admin URL updates the admin-only
  // mode cookie so Dummy/Live survives the next navigation without the param.
  syncAdminDataModeCookie(request, response);
  syncAdminIncludeTestCookie(request, response);
  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
