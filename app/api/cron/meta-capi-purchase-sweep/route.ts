import { NextResponse } from "next/server";
import { sweepAbandonedMetaPurchases } from "@/lib/meta/capi-purchase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Vercel Cron + opportunistic callers: send Meta CAPI Purchase for paid
 * checkout sessions older than 30 minutes that never got a Purchase.
 * Secured with CRON_SECRET (Authorization: Bearer …) when set.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (secret) {
    const auth = request.headers.get("authorization");
    if (auth !== `Bearer ${secret}`) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  try {
    const attempted = await sweepAbandonedMetaPurchases();
    return NextResponse.json({ ok: true, attempted });
  } catch (err) {
    console.error("meta CAPI purchase sweep cron failed:", err);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
