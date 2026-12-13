import { NextResponse } from "next/server";
import { pullMetaAdSpend } from "@/lib/meta/ad-spend-pull";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Vercel Cron: pull Meta Marketing API Insights (ad × day) into
 * public.ad_spend. Secured with CRON_SECRET (Authorization: Bearer …)
 * when set — same posture as meta-capi-purchase-sweep.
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
    const result = await pullMetaAdSpend();
    return NextResponse.json(result);
  } catch (err) {
    console.error("meta ad spend pull cron failed:", err);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
