/**
 * Checks if a filter value is a numeric Meta ID (e.g. campaign_id, adset_id, ad_id).
 * Meta Graph API IDs are 64-bit integer strings consisting of digits.
 * Safe to import in both Server and Client Components.
 */
export function isMetaId(value: string | null | undefined): boolean {
  if (!value) return false;
  return /^\d+$/.test(value.trim());
}
