import { createAdminClient } from "@/lib/supabase/admin";

let ownerKnown = false;

export async function ownerExists(): Promise<boolean> {
  if (ownerKnown) return true;
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("kit_settings")
      .select("key")
      .eq("key", "owner_user_id")
      .maybeSingle();
    if (error) return true;
    if (data) {
      ownerKnown = true;
      return true;
    }
    return false;
  } catch {
    return true;
  }
}
