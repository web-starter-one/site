import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export async function POST(request: Request) {
  const admin = createAdminClient();

  const { data: existing, error: readError } = await admin
    .from("kit_settings")
    .select("key")
    .eq("key", "owner_user_id")
    .maybeSingle();
  if (readError) {
    return NextResponse.json({ error: "failed" }, { status: 400 });
  }
  if (existing) {
    return NextResponse.json({ error: "owner_exists" }, { status: 409 });
  }

  let body: { email?: unknown };
  try {
    body = (await request.json()) as { email?: unknown };
  } catch {
    return NextResponse.json({ error: "failed" }, { status: 400 });
  }

  const email = String(body.email ?? "")
    .trim()
    .toLowerCase();
  if (!EMAIL_RE.test(email)) {
    return NextResponse.json({ error: "invalid_email" }, { status: 400 });
  }

  const link = await admin.auth.admin.generateLink({
    type: "magiclink",
    email,
  });
  const hashed = link.data?.properties?.hashed_token;
  const user = link.data?.user;
  if (link.error || !user || !hashed) {
    return NextResponse.json({ error: "failed" }, { status: 400 });
  }
  const userId = user.id;

  const cookieClient = await createClient();
  const first = await cookieClient.auth.verifyOtp({
    type: "email",
    token_hash: hashed,
  });
  let signError = first.error;
  const emailOtp = link.data?.properties?.email_otp;
  if (signError && typeof emailOtp === "string" && emailOtp.length > 0) {
    const second = await cookieClient.auth.verifyOtp({
      type: "email",
      email,
      token: emailOtp,
    });
    signError = second.error;
  }
  if (signError) {
    return NextResponse.json({ error: "failed" }, { status: 400 });
  }

  const inserted = await admin.from("kit_settings").insert({
    key: "owner_user_id",
    value: userId,
  });
  if (inserted.error) {
    const exists =
      inserted.error.code === "23505" ||
      /duplicate|unique/i.test(inserted.error.message ?? "");
    await cookieClient.auth.signOut();
    if (exists) {
      return NextResponse.json({ error: "owner_exists" }, { status: 409 });
    }
    return NextResponse.json({ error: "failed" }, { status: 400 });
  }

  const updated = await admin
    .from("customers")
    .update({ is_admin: true })
    .eq("id", userId)
    .select("id");
  if (!updated.data || updated.data.length === 0) {
    await admin.from("customers").insert({
      id: userId,
      email,
      is_admin: true,
    });
  }

  return NextResponse.json({ ok: true }, { status: 200 });
}
