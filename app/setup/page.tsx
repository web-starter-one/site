import { redirect } from "next/navigation";
import { ownerExists } from "@/lib/kit/owner";
import SetupForm from "./setup-form";

export default async function SetupPage() {
  if (await ownerExists()) redirect("/login");

  return (
    <div className="flex flex-1 items-center justify-center bg-page px-4 py-10">
      <SetupForm />
    </div>
  );
}
