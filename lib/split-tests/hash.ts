import { createHash } from "node:crypto";

/**
 * Deterministic 50/50 (or N-way) bucket from visitor id + test key.
 * Same inputs → same arm index forever.
 */
export function armIndexForVisitor(
  visitorId: string,
  testKey: string,
  armCount: number
): number {
  if (armCount <= 0) return 0;
  const digest = createHash("sha256")
    .update(`${visitorId}\0${testKey}`, "utf8")
    .digest();
  // First 4 bytes as unsigned 32-bit → stable mod armCount.
  const n = digest.readUInt32BE(0);
  return n % armCount;
}
