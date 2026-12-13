/** Live vs Dummy data source for every /admin reporting page. */
export type AdminDataMode = "live" | "dummy";

/** Cookie name — path-scoped to /admin so nothing outside admin ever sends it. */
export const ADMIN_DATA_MODE_COOKIE = "kit_admin_data_mode";

/** ~1 year — mode sticks until the admin switches it back. */
export const ADMIN_DATA_MODE_MAX_AGE = 60 * 60 * 24 * 365;

export function parseAdminDataModeParam(
  value: string | undefined | null
): AdminDataMode | null {
  if (value === "dummy" || value === "live") return value;
  return null;
}

/** URL/cookie string → mode; anything other than "dummy" is Live. */
export function normalizeAdminDataMode(
  value: string | undefined | null
): AdminDataMode {
  return value === "dummy" ? "dummy" : "live";
}

/** Client-side write used by the Live/Dummy toggle (path /admin only). */
export function writeAdminDataModeCookie(mode: AdminDataMode) {
  if (typeof document === "undefined") return;
  const secure =
    typeof location !== "undefined" && location.protocol === "https:"
      ? "; Secure"
      : "";
  document.cookie = `${ADMIN_DATA_MODE_COOKIE}=${mode}; Path=/admin; Max-Age=${ADMIN_DATA_MODE_MAX_AGE}; SameSite=Lax${secure}`;
}
