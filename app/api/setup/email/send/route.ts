import { NextResponse } from "next/server";
import { getAdminApiAccess } from "@/lib/admin/guard";
import { emailConfirmed, sendSignInCode } from "@/lib/kit/email";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

export async function POST() {
  const access = await getAdminApiAccess();
  if (!access.ok) {
    return NextResponse.json({ error: "not_available" }, { status: access.status });
  }

  if (await emailConfirmed()) {
    return NextResponse.json({ ok: true, confirmed: true }, { status: 200 });
  }

  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const email = (data.user?.email ?? "").trim().toLowerCase();
  const result = await sendSignInCode(email);
  if (result === "sent") {
    return NextResponse.json({ ok: true }, { status: 200 });
  }
  if (result === "cooldown") {
    return NextResponse.json({ error: "cooldown" }, { status: 429 });
  }
  if (result === "no_sender") {
    return NextResponse.json({ error: "no_sender" }, { status: 503 });
  }
  return NextResponse.json({ error: "failed" }, { status: 500 });
}
