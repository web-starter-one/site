import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { resolveSafeDestination } from "@/lib/auth/redirect";
import { finishSessionRedirect } from "@/lib/auth/finish-session-redirect";

// Completes the OAuth (Google) sign-in round trip, and PKCE email links
// that land here with a one-time ?code=. Token-hash magic links use
// /auth/confirm instead.
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const token_hash = searchParams.get("token_hash");
  const type = searchParams.get("type");
  const next = resolveSafeDestination(searchParams.get("next"));

  if (token_hash && type) {
    const confirm = new URL("/auth/confirm", origin);
    confirm.searchParams.set("token_hash", token_hash);
    confirm.searchParams.set("type", type);
    confirm.searchParams.set("next", next);
    return NextResponse.redirect(confirm);
  }

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      const { data: userData } = await supabase.auth.getUser();
      return finishSessionRedirect(origin, next, userData.user);
    }
  }

  return NextResponse.redirect(`${origin}/login?error=auth_callback_failed`);
}
