import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { redirectToLogin } from "@/lib/auth/redirect";

export type AdminUser = {
  id: string;
  email: string;
};

// The single server-side check every current and future /admin page and
// /admin API route calls first. next/navigation's redirect() works the
// same way in both Server Components and Route Handlers, so one function
// covers both — there is no separate client-side check anywhere.
//
// Not signed in -> /login. Signed in but not flagged is_admin -> /members.
// Only a customer row with is_admin = true (set by hand in the database;
// see supabase/migrations/0008_admin_flag.sql) passes.
//
// Reads is_admin through the normal session-scoped client, not the
// service-role admin client — the existing "Customers can read their own
// profile" RLS policy already allows a signed-in user to read this column
// on their own row, so no new policy or elevated access is needed here.
//
// Fails closed, never crashes: if the is_admin column doesn't exist yet
// (migration 0008 not yet run by hand) or the read errors for any other
// reason, that's treated as "not admin" — same redirect as a genuine
// non-admin, not a thrown error.
export async function requireAdmin(): Promise<AdminUser> {
  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();

  if (!userData.user) {
    await redirectToLogin();
  }
  const user = userData.user!;

  let isAdmin = false;
  try {
    const { data: customer, error } = await supabase
      .from("customers")
      .select("is_admin")
      .eq("id", user.id)
      .maybeSingle();

    isAdmin = !error && customer?.is_admin === true;
  } catch {
    isAdmin = false;
  }

  if (!isAdmin) {
    redirect("/members");
  }

  return { id: user.id, email: user.email ?? "" };
}

export type AdminApiAccess =
  | { ok: true; userId: string }
  | { ok: false; status: 401 | 403; error: string };

// The same is_admin check as requireAdmin(), but for API route handlers
// instead of pages — a redirect() response makes no sense as the answer
// to a fetch() call, so this returns a plain result the caller turns
// into a JSON error response instead. Same reasoning as
// lib/members/app-access.ts's getFireAppApiAccess() alongside its
// page-oriented requireFireAppAccess().
export async function getAdminApiAccess(): Promise<AdminApiAccess> {
  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();

  if (!userData.user) {
    return { ok: false, status: 401, error: "Not authenticated" };
  }
  const user = userData.user;

  let isAdmin = false;
  try {
    const { data: customer, error } = await supabase
      .from("customers")
      .select("is_admin")
      .eq("id", user.id)
      .maybeSingle();

    isAdmin = !error && customer?.is_admin === true;
  } catch {
    isAdmin = false;
  }

  if (!isAdmin) {
    return { ok: false, status: 403, error: "Not available" };
  }

  return { ok: true, userId: user.id };
}

// A boolean-only, never-redirecting check for gating owner-only UI on an
// otherwise-normal member page (e.g. the Fire App design page's
// "Compare judges" button) — a normal member rendering that page must
// never be redirected just because this check ran. Same fail-closed
// reasoning as requireAdmin(): anything other than a genuine
// is_admin = true row reads as false.
export async function isCurrentUserAdmin(): Promise<boolean> {
  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return false;

  try {
    const { data: customer, error } = await supabase
      .from("customers")
      .select("is_admin")
      .eq("id", userData.user.id)
      .maybeSingle();
    return !error && customer?.is_admin === true;
  } catch {
    return false;
  }
}
