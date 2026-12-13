import { NextResponse } from "next/server";
import { sendSignInCode } from "@/lib/kit/email";

export const runtime = "nodejs";

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export async function POST(request: Request) {
  let body: { email?: unknown };
  try {
    body = (await request.json()) as { email?: unknown };
  } catch {
    return NextResponse.json({ error: "invalid_email" }, { status: 400 });
  }

  const email = String(body.email ?? "")
    .trim()
    .toLowerCase();
  if (!EMAIL_RE.test(email)) {
    return NextResponse.json({ error: "invalid_email" }, { status: 400 });
  }

  const result = await sendSignInCode(email);
  if (result === "sent" || result === "no_account") {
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
