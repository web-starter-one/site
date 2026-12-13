import { NextResponse, type NextRequest } from "next/server";
import { getSalesPageVersionByPreviewCode } from "@/lib/sales-pages/versions";
import { isCurrentUserAdmin } from "@/lib/admin/guard";
import {
  SALES_PAGE_VERSION_COOKIE,
  SALES_PAGE_ADMIN_PREVIEW_COOKIE,
  SALES_PAGE_VERSION_MAX_AGE,
  cookieOptions,
} from "@/lib/tracking/cookies";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ code: string }> }
) {
  const { code } = await params;

  // If code contains a dot (e.g. static file like favicon.ico), 404 instead of redirecting
  if (code.includes(".")) {
    return new NextResponse(null, { status: 404 });
  }

  const version = getSalesPageVersionByPreviewCode(code);

  // Unknown preview code -> redirect to / with nothing revealed
  if (!version) {
    return NextResponse.redirect(new URL("/", request.url));
  }

  // Non-admin visitor -> redirect to / with nothing revealed
  const isAdmin = await isCurrentUserAdmin();
  if (!isAdmin) {
    return NextResponse.redirect(new URL("/", request.url));
  }

  // Admin opening a valid preview code:
  // Redirect to "/" with preview cookie set for this visit,
  // and refresh the 30-day stamp cookie with this version.
  const response = NextResponse.redirect(new URL("/", request.url));
  const options = cookieOptions();

  // Session cookie for admin preview
  response.cookies.set(SALES_PAGE_ADMIN_PREVIEW_COOKIE, version.stamp, {
    ...options,
  });

  response.cookies.set(SALES_PAGE_VERSION_COOKIE, version.stamp, {
    ...options,
    maxAge: SALES_PAGE_VERSION_MAX_AGE,
  });

  return response;
}
