import { cookies } from "next/headers";
import type { NextRequest, NextResponse } from "next/server";
import {
  ADMIN_DATA_MODE_COOKIE,
  ADMIN_DATA_MODE_MAX_AGE,
  parseAdminDataModeParam,
  type AdminDataMode,
} from "./data-mode";

/**
 * Resolve the admin data mode for a server render.
 * Precedence: explicit ?data=dummy|live → cookie → Live.
 * (Cookie sync for an explicit URL param is handled in proxy.ts on the
 * same request; the toggle also writes the cookie from the client.)
 */
export async function resolveAdminDataMode(
  dataParam: string | undefined | null
): Promise<AdminDataMode> {
  const fromUrl = parseAdminDataModeParam(dataParam);
  if (fromUrl) return fromUrl;

  const jar = await cookies();
  const fromCookie = parseAdminDataModeParam(
    jar.get(ADMIN_DATA_MODE_COOKIE)?.value
  );
  return fromCookie ?? "live";
}

/**
 * When an /admin request carries an explicit ?data= param, stamp it onto
 * the response cookie so the next navigation without the param keeps the
 * same mode. No-op outside /admin or when data is absent/invalid.
 */
export function syncAdminDataModeCookie(
  request: NextRequest,
  response: NextResponse
) {
  if (!request.nextUrl.pathname.startsWith("/admin")) return;
  const mode = parseAdminDataModeParam(request.nextUrl.searchParams.get("data"));
  if (!mode) return;
  response.cookies.set(ADMIN_DATA_MODE_COOKIE, mode, {
    path: "/admin",
    maxAge: ADMIN_DATA_MODE_MAX_AGE,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });
}
