import { NextResponse } from "next/server";
import { getAdminApiAccess } from "@/lib/admin/guard";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

const CODE_RE = /^\d{6,10}$/;

export async function POST(request: Request) {
  const access = await getAdminApiAccess();
  if (!access.ok) {
    return NextResponse.json({ error: "not_available" }, { status: access.status });
  }

  let body: { code?: unknown };
  try {
    body = (await request.json()) as { code?: unknown };
  } catch {
    return NextResponse.json({ error: "wrong_code" }, { status: 400 });
  }

  const code = String(body.code ?? "").trim();
  if (!CODE_RE.test(code)) {
    return NextResponse.json({ error: "wrong_code" }, { status: 400 });
  }

  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const email = (data.user?.email ?? "").trim().toLowerCase();
  const verified = await supabase.auth.verifyOtp({
    email,
    token: code,
    type: "email",
  });
  if (verified.error) {
    return NextResponse.json({ error: "wrong_code" }, { status: 400 });
  }

  const admin = createAdminClient();
  const written = await admin.from("kit_settings").upsert({
    key: "email_confirmed_at",
    value: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });
  if (written.error) {
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }

  return NextResponse.json({ ok: true }, { status: 200 });
}
