import { resolveSafeDestination } from "@/lib/auth/redirect";
import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { kitConfig } from "@/kit.config";
import PageViewTracker from "@/lib/tracking/page-view-tracker";
import ResetPasswordForm from "./reset-password-form";

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
  const redirectTo = resolveSafeDestination(next);
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) {
    redirect("/login");
  }

  return (
    <div className="flex flex-1 items-center justify-center bg-page px-4 py-10">
      <PageViewTracker />
      <div className="w-full max-w-[400px] rounded-2xl border border-border bg-surface p-6 sm:p-8">
        <div className="flex items-center gap-2">
          <span className="font-heading text-base font-bold text-ink">
            {kitConfig.siteName}
          </span>
        </div>
        <h1 className="mt-6 text-[24px] text-ink">Set a new password</h1>
        <ResetPasswordForm redirectTo={redirectTo} />
      </div>
    </div>
  );
}
