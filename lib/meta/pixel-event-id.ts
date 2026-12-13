/** Browser-only event id for Meta Pixel fbq('track') dedupe. */
export function newPixelEventId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `px_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}
