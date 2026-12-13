import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getAdminApiAccess } from "@/lib/admin/guard";
import { sendWelcomeEmailTest } from "@/lib/email/send-welcome";

export const runtime = "nodejs";

export async function POST() {
  const access = await getAdminApiAccess();
  if (!access.ok) {
    return NextResponse.json(
      { error: access.error },
      { status: access.status }
    );
  }

  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  const email = userData.user?.email?.trim() ?? "";
  if (!email) {
    return NextResponse.json(
      { error: "No email on this account." },
      { status: 400 }
    );
  }

  const sent = await sendWelcomeEmailTest(email, access.userId);
  if (!sent) {
    return NextResponse.json(
      { error: "Could not send the test email." },
      { status: 500 }
    );
  }
  return NextResponse.json({ ok: true });
}
