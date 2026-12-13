import { createAdminClient } from "@/lib/supabase/admin";

const MAX_EMBED_ID_LENGTH = 128;
const MIN_DURATION = 0.5;
const MAX_DURATION = 86_400;

export function isUsableVslDuration(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= MIN_DURATION &&
    value <= MAX_DURATION
  );
}

export function isUsableVslEmbedId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= MAX_EMBED_ID_LENGTH
  );
}

/**
 * Best-effort first-seen duration for an embed. Never throws. First
 * insert wins — a new video is a new embed_id.
 */
export async function insertVslEmbedDuration(
  embedId: string,
  durationSeconds: number
): Promise<void> {
  if (!isUsableVslEmbedId(embedId) || !isUsableVslDuration(durationSeconds)) {
    return;
  }
  const admin = createAdminClient();
  const { error } = await admin.from("vsl_embed_durations").upsert(
    {
      embed_id: embedId,
      duration_seconds: durationSeconds,
    },
    { onConflict: "embed_id", ignoreDuplicates: true }
  );
  if (error) {
    throw new Error(error.message);
  }
}
