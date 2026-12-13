import { redirect } from "next/navigation";
import { ownerExists } from "@/lib/kit/owner";
import { resolveSafeDestination } from "@/lib/auth/redirect";
import PageViewTracker from "@/lib/tracking/page-view-tracker";
import AuthForm from "./auth-form";

// ?next=<path> carries the page a signed-out visitor was actually trying
// to reach (see lib/auth/redirect.ts's redirectToLogin(), which every
// server-side guard now calls instead of redirecting here blind) — it's
// re-validated on this end too, since anyone can hand-craft a link to
// this page with their own ?next= value.
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string; email?: string }>;
}) {
  if (!(await ownerExists())) redirect("/setup");
  const { next, error, email } = await searchParams;
  const redirectTo = resolveSafeDestination(next);
  const initialEmail = (email ?? "").trim().toLowerCase();

  return (
    <div className="flex flex-1 items-center justify-center bg-page px-4 py-10">
      <PageViewTracker />
      <AuthForm
        redirectTo={redirectTo}
        initialEmail={initialEmail}
        callbackError={
          error === "auth_callback_failed"
            ? "Sign-in link failed. Try again."
            : null
        }
      />
    </div>
  );
}
