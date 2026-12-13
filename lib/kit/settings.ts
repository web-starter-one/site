import { createAdminClient } from "@/lib/supabase/admin";

export async function getKitSetting(key: string): Promise<string | null> {
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("kit_settings")
      .select("value")
      .eq("key", key)
      .maybeSingle();
    if (error || !data || typeof data.value !== "string") return null;
    return data.value;
  } catch {
    return null;
  }
}

export function stripeMode(): "test" | "live" | null {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return null;
  if (key.startsWith("sk_test") || key.startsWith("rk_test")) return "test";
  if (key.startsWith("sk_live") || key.startsWith("rk_live")) return "live";
  return null;
}
