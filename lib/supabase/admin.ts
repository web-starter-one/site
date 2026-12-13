import { createClient as createSupabaseClient } from "@supabase/supabase-js";

// Server-only. Uses the Supabase service role key, which bypasses Row
// Level Security entirely, for trusted server code that legitimately
// needs to read/write tables regular users can't touch (products,
// purchases, updating a customer's Stripe id, etc).
//
// Never import this file from a "use client" component — the service
// role key must never reach the browser.
export function createAdminClient() {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    }
  );
}
