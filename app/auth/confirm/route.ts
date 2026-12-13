import { NextResponse } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { resolveSafeDestination } from "@/lib/auth/redirect";
import { finishSessionRedirect } from "@/lib/auth/finish-session-redirect";

const EMAIL_OTP_TYPES = new Set<EmailOtpType>(["email", "recovery"]);

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const token_hash = searchParams.get("token_hash");
  const typeParam = searchParams.get("type");
  const next = resolveSafeDestination(searchParams.get("next"));

  if (
    token_hash &&
    typeParam &&
    EMAIL_OTP_TYPES.has(typeParam as EmailOtpType)
  ) {
    const type = typeParam as EmailOtpType;
    const supabase = await createClient();
    const { error } = await supabase.auth.verifyOtp({ token_hash, type });
    if (!error) {
      const { data: userData } = await supabase.auth.getUser();
      const destination =
        type === "recovery"
          ? `/login/reset-password?next=${encodeURIComponent(next)}`
          : next;
      return finishSessionRedirect(origin, destination, userData.user);
    }
  }

  return NextResponse.redirect(`${origin}/login?error=auth_callback_failed`);
}
