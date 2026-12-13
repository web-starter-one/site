import type { SupabaseClient } from "@supabase/supabase-js";
import { isCurrentUserAdmin } from "@/lib/admin/guard";
import { createAdminClient } from "@/lib/supabase/admin";
import { readAttributionFromCookies } from "@/lib/tracking/attribution";
import { isAnalyticsTestContext } from "@/lib/tracking/test-context";
import { armIndexForVisitor } from "@/lib/split-tests/hash";
import type { SplitTestArm, SplitTestRow } from "@/lib/split-tests/types";

function parseArms(raw: unknown): SplitTestArm[] {
  if (!Array.isArray(raw)) return [];
  const arms: SplitTestArm[] = [];
  for (const item of raw) {
    if (
      item &&
      typeof item === "object" &&
      typeof (item as { key?: unknown }).key === "string" &&
      typeof (item as { label?: unknown }).label === "string"
    ) {
      arms.push({
        key: (item as { key: string }).key,
        label: (item as { label: string }).label,
      });
    }
  }
  return arms;
}

function rowFromDb(data: {
  id: string;
  key: string;
  name: string;
  description: string | null;
  status: string;
  arms: unknown;
  created_at: string;
}): SplitTestRow | null {
  const arms = parseArms(data.arms);
  if (arms.length === 0) return null;
  if (data.status !== "disabled" && data.status !== "enabled") return null;
  return {
    id: data.id,
    key: data.key,
    name: data.name,
    description: data.description,
    status: data.status,
    arms,
    created_at: data.created_at,
  };
}

async function loadTest(
  admin: SupabaseClient,
  testKey: string
): Promise<SplitTestRow | null> {
  try {
    const { data, error } = await admin
      .from("split_tests")
      .select("id, key, name, description, status, arms, created_at")
      .eq("key", testKey)
      .maybeSingle();
    if (error || !data) return null;
    return rowFromDb(data);
  } catch {
    // Table missing (migration not applied) or unexpected error.
    return null;
  }
}

/** Query param name for admin arm preview: st_<testKey>. */
export function splitTestPreviewParamName(testKey: string): string {
  return `st_${testKey}`;
}

/**
 * Admin-only arm override from ?st_<testKey>=<armKey>.
 * Returns null for non-admins, missing/invalid params, or unknown arms.
 * Never writes anything.
 */
export async function readAdminSplitTestPreviewArm(
  testKey: string,
  searchParams: Record<string, string | string[] | undefined>,
  options: { admin?: SupabaseClient } = {}
): Promise<string | null> {
  if (!(await isCurrentUserAdmin())) return null;

  const param = splitTestPreviewParamName(testKey);
  const raw = searchParams[param];
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value || typeof value !== "string") return null;

  const db = options.admin ?? createAdminClient();
  const test = await loadTest(db, testKey);
  if (!test) return null;
  return test.arms.some((a) => a.key === value) ? value : null;
}

/**
 * Record first exposure. Idempotent via unique (test_key, visitor_id).
 * Fire-and-forget friendly — never throws.
 */
export async function recordSplitTestAssignment(
  admin: SupabaseClient,
  input: { testKey: string; visitorId: string; armKey: string }
): Promise<void> {
  try {
    const { error } = await admin.from("split_test_assignments").upsert(
      {
        test_key: input.testKey,
        visitor_id: input.visitorId,
        arm_key: input.armKey,
      },
      { onConflict: "test_key,visitor_id", ignoreDuplicates: true }
    );
    if (error) {
      console.error(
        "split_test_assignments: failed to record:",
        error.message
      );
    }
  } catch (err) {
    console.error("split_test_assignments: unexpected error:", err);
  }
}

export type ResolveArmResult = {
  armKey: string;
  /** True when the test is enabled and a visitor was bucketed. */
  enabled: boolean;
};

/**
 * Resolve which arm a visitor sees for one test.
 * - Missing / errored / disabled test → first arm, no assignment written.
 * - Enabled → deterministic arm from kit_vid + test key; assignment
 *   recorded fire-and-forget (does not block), except for admins and
 *   is_test members (and browsers with the test-traffic cookie) who
 *   still resolve an arm but are never written to split_test_assignments.
 */
export async function resolveSplitTestArm(
  testKey: string,
  options: { admin?: SupabaseClient } = {}
): Promise<ResolveArmResult> {
  const admin = options.admin ?? createAdminClient();
  const test = await loadTest(admin, testKey);
  const fallbackArm = test?.arms[0]?.key ?? "";

  if (!test || test.status !== "enabled") {
    return { armKey: fallbackArm, enabled: false };
  }

  const { visitorId } = await readAttributionFromCookies();
  if (!visitorId) {
    return { armKey: fallbackArm, enabled: false };
  }

  const index = armIndexForVisitor(visitorId, testKey, test.arms.length);
  const armKey = test.arms[index]?.key ?? fallbackArm;

  // Admins and test members still get a resolved arm for rendering, but
  // must not inflate visitor denominators.
  if (!(await isAnalyticsTestContext())) {
    void recordSplitTestAssignment(admin, {
      testKey,
      visitorId,
      armKey,
    });
  }

  return { armKey, enabled: true };
}

/**
 * Snapshot { test_key: arm_key } for every currently enabled test,
 * bucketing + recording assignments the same way resolve does (admins
 * excluded from assignment writes). Empty object when none enabled or
 * tables missing. Never throws.
 */
export async function snapshotEnabledSplitTestArms(
  options: { admin?: SupabaseClient } = {}
): Promise<Record<string, string>> {
  const admin = options.admin ?? createAdminClient();
  const out: Record<string, string> = {};

  try {
    const { data, error } = await admin
      .from("split_tests")
      .select("id, key, name, description, status, arms, created_at")
      .eq("status", "enabled");

    if (error || !data) return out;

    const { visitorId } = await readAttributionFromCookies();
    const skipAssignment = await isCurrentUserAdmin();

    for (const raw of data) {
      const test = rowFromDb(raw);
      if (!test) continue;
      const fallbackArm = test.arms[0].key;

      if (!visitorId) {
        out[test.key] = fallbackArm;
        continue;
      }

      const index = armIndexForVisitor(
        visitorId,
        test.key,
        test.arms.length
      );
      const armKey = test.arms[index]?.key ?? fallbackArm;
      out[test.key] = armKey;

      if (!skipAssignment) {
        void recordSplitTestAssignment(admin, {
          testKey: test.key,
          visitorId,
          armKey,
        });
      }
    }
  } catch (err) {
    console.error("split_tests: snapshotEnabled unexpected error:", err);
  }

  return out;
}

/** List all tests for the admin management page. Never throws. */
export async function listSplitTests(
  options: { admin?: SupabaseClient } = {}
): Promise<SplitTestRow[]> {
  const admin = options.admin ?? createAdminClient();
  try {
    const { data, error } = await admin
      .from("split_tests")
      .select("id, key, name, description, status, arms, created_at")
      .order("created_at", { ascending: true });

    if (error || !data) return [];
    return data
      .map((row) => rowFromDb(row))
      .filter((row): row is SplitTestRow => row !== null);
  } catch {
    return [];
  }
}

/** Load one test by key. Never throws. */
export async function getSplitTestByKey(
  testKey: string,
  options: { admin?: SupabaseClient } = {}
): Promise<SplitTestRow | null> {
  const admin = options.admin ?? createAdminClient();
  return loadTest(admin, testKey);
}

export async function setSplitTestStatus(
  testKey: string,
  status: "disabled" | "enabled",
  options: { admin?: SupabaseClient } = {}
): Promise<{ ok: true } | { ok: false; error: string }> {
  const admin = options.admin ?? createAdminClient();
  try {
    const { error } = await admin
      .from("split_tests")
      .update({ status })
      .eq("key", testKey);

    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Update failed",
    };
  }
}
