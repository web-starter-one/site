import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin/guard";
import { renderWelcomeEmail } from "@/lib/email/welcome-email";
import SendWelcomeTestButton from "./send-welcome-test-button";

export const metadata: Metadata = {
  title: "Welcome email",
};

export default async function AdminWelcomeEmailPage() {
  const adminUser = await requireAdmin();
  const sampleEmail = adminUser.email || "admin@example.com";
  const { html } = renderWelcomeEmail(sampleEmail);

  return (
    <div className="flex flex-1 flex-col px-4 py-7 sm:px-8 sm:py-8">
      <div className="mx-auto flex w-full max-w-[720px] flex-col gap-6">
        <h1 className="text-[32px] leading-tight text-ink">Welcome email</h1>
        <iframe
          title="Welcome email preview"
          srcDoc={html}
          className="h-[720px] w-full rounded-[12px] border border-border bg-page"
        />
        <SendWelcomeTestButton />
      </div>
    </div>
  );
}
