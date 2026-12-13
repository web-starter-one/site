import { redirect } from "next/navigation";
import { isCurrentUserAdmin } from "@/lib/admin/guard";
import { emailConfirmed, emailSenderReady } from "@/lib/kit/email";
import { createClient } from "@/lib/supabase/server";
import EmailStepForm from "./email-step-form";

export default async function EmailSetupPage() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/login");
  if (!(await isCurrentUserAdmin())) redirect("/members");
  if (await emailConfirmed()) redirect("/members");
  if (!emailSenderReady()) redirect("/members");

  return (
    <div className="flex flex-1 items-center justify-center bg-page px-4 py-10">
      <EmailStepForm email={data.user.email ?? ""} />
    </div>
  );
}
