import { createClient } from "@/lib/supabase/server";

export type CurrentMemberInfo = {
  name: string | null;
  email: string;
};

// Powers the nav's avatar dropdown (NAV-DROPDOWN) — both app/members/layout.tsx
// and app/admin/layout.tsx call this once to get the signed-in member's
// display name and email, to pass into MembersNav as props. The name
// resolution chain is the same one app/members/page.tsx's dashboard
// greeting already uses: `customers.display_name` first (set at signup,
// see supabase/migrations/0002_auto_create_customer.sql), then whatever
// name the OAuth provider handed Supabase (`full_name`/`name` in
// `user_metadata`, present for a Google sign-in, absent for email/
// password), then null — the avatar's initials fall back to the email's
// first letter in that last case (see members-nav.tsx). Reads through
// the normal session-scoped client, not the service-role admin client —
// same as lib/admin/guard.ts's own admin checks, this only ever reads the
// signed-in user's own row, already allowed by the existing "customers
// can read their own profile" RLS policy.
//
// Returns null if nobody's signed in. Both layouts' own pages already
// redirect a logged-out visitor before this ever renders, so this is a
// belt-and-suspenders case, not a path either layout actually hits — but
// MembersNav's own props all default safely (initials fall back to "?")
// so a null return here is still safe to render regardless.
export async function getCurrentMemberInfo(): Promise<CurrentMemberInfo | null> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const user = data.user;
  if (!user) return null;

  const { data: customerRow } = await supabase
    .from("customers")
    .select("display_name")
    .eq("id", user.id)
    .maybeSingle();

  const name =
    customerRow?.display_name ??
    (user.user_metadata?.full_name as string | undefined) ??
    (user.user_metadata?.name as string | undefined) ??
    null;

  return { name, email: user.email ?? "" };
}
