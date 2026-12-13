import type { NextRequest, NextResponse } from "next/server";

/** Cookie path-scoped to /admin, same pattern as Live/Dummy. */
export const ADMIN_INCLUDE_TEST_COOKIE = "kit_admin_include_test";

export const ADMIN_INCLUDE_TEST_MAX_AGE = 60 * 60 * 24 * 365;

export function parseIncludeTestParam(
  value: string | undefined | null
): boolean | null {
  if (value === "1" || value === "true") return true;
  if (value === "0" || value === "false") return false;
  return null;
}

export function normalizeIncludeTest(
  value: string | undefined | null
): boolean {
  return parseIncludeTestParam(value) === true;
}

/** Client-side write used by the Include test data toggle. */
export function writeAdminIncludeTestCookie(includeTest: boolean) {
  if (typeof document === "undefined") return;
  const secure =
    typeof location !== "undefined" && location.protocol === "https:"
      ? "; Secure"
      : "";
  const value = includeTest ? "1" : "0";
  document.cookie = `${ADMIN_INCLUDE_TEST_COOKIE}=${value}; Path=/admin; Max-Age=${ADMIN_INCLUDE_TEST_MAX_AGE}; SameSite=Lax${secure}`;
}

export function syncAdminIncludeTestCookie(
  request: NextRequest,
  response: NextResponse
) {
  if (!request.nextUrl.pathname.startsWith("/admin")) return;
  const parsed = parseIncludeTestParam(
    request.nextUrl.searchParams.get("include_test")
  );
  if (parsed === null) return;
  response.cookies.set(ADMIN_INCLUDE_TEST_COOKIE, parsed ? "1" : "0", {
    path: "/admin",
    maxAge: ADMIN_INCLUDE_TEST_MAX_AGE,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });
}
