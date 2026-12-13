import { NextResponse } from "next/server";
import { getAdminApiAccess } from "@/lib/admin/guard";
import {
  adNumbersStatus,
  importAdNumbers,
  removeAdNumbers,
} from "@/lib/kit/ad-numbers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// KIT-016 (J43): the door for ad numbers. Only the site's admin, signed
// in, can use it. GET says what is stored; POST stores rows; DELETE
// (KIT-017) removes everything stored for one ad account.

export async function GET() {
  const access = await getAdminApiAccess();
  if (!access.ok) {
    return NextResponse.json({ error: access.error }, { status: access.status });
  }
  try {
    return NextResponse.json(await adNumbersStatus());
  } catch (err) {
    console.error("ad numbers status failed:", err);
    return NextResponse.json({ error: "Something went wrong." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const access = await getAdminApiAccess();
  if (!access.ok) {
    return NextResponse.json({ error: access.error }, { status: access.status });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  try {
    const result = await importAdNumbers(body);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 });
    }
    return NextResponse.json(result);
  } catch (err) {
    console.error("ad numbers import failed:", err);
    return NextResponse.json({ error: "Something went wrong." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const access = await getAdminApiAccess();
  if (!access.ok) {
    return NextResponse.json({ error: access.error }, { status: access.status });
  }

  const adAccountId = new URL(request.url).searchParams.get("ad_account_id");
  try {
    const result = await removeAdNumbers(adAccountId);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 });
    }
    return NextResponse.json(result);
  } catch (err) {
    console.error("ad numbers removal failed:", err);
    return NextResponse.json({ error: "Something went wrong." }, { status: 500 });
  }
}
