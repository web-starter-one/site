/**
 * Meta click-id cookie / CAPI fbc value: fb.1.<unix_ms>.<fbclid>
 * Creation time is Unix milliseconds (Conversions API spec).
 * fbclid is never modified. One builder for cookie write and CAPI send.
 */
export function buildFbcFromFbclid(
  fbclid: string,
  creationTime?: Date | string | number | null
): string | null {
  if (typeof fbclid !== "string" || fbclid.length === 0) return null;

  let unixMs = Date.now();
  if (creationTime != null && creationTime !== "") {
    const ms =
      typeof creationTime === "number" && Number.isFinite(creationTime)
        ? creationTime
        : new Date(creationTime).getTime();
    if (Number.isFinite(ms)) unixMs = Math.floor(ms);
  }

  return `fb.1.${unixMs}.${fbclid}`;
}
