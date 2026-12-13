// Sales-page VSL playback marks — one list for the player tracker and the
// admin action report, so a replacement cut can't drift the two apart.
//
// Duration is NOT hardcoded. The sales player reports it; we store one
// row per embed id (see public.vsl_embed_durations). /admin/events reads
// that table and labels each milestone row with the duration of the
// embed on the event. If none is recorded yet, the label is percent only.

export const VSL_MILESTONE_PERCENTS = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 25, 50, 75, 95,
] as const;

export type VslMilestonePercent = (typeof VSL_MILESTONE_PERCENTS)[number];

/** Seconds into the sales VSL when the price is mentioned (9:40). */
export const offerRevealSeconds = 580;

export function vslSecondsAtPercent(
  percent: number,
  durationSeconds: number
): number {
  return Math.round((durationSeconds * percent) / 100);
}

export function formatVslTimecode(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

export function vslReachedLabel(
  percent: number,
  durationSeconds: number | null
): string {
  if (
    durationSeconds === null ||
    !Number.isFinite(durationSeconds) ||
    durationSeconds <= 0
  ) {
    return `Reached ${percent}% of the video`;
  }
  const stamp = formatVslTimecode(vslSecondsAtPercent(percent, durationSeconds));
  return `Reached ${percent}% of the video (${stamp})`;
}

export function vslMilestoneActionId(
  percent: number,
  embedId: string | null
): string {
  return embedId
    ? `vsl_milestone_${percent}_${embedId}`
    : `vsl_milestone_${percent}`;
}

export function vslMutedMilestoneActionId(
  percent: number,
  embedId: string | null
): string {
  return embedId
    ? `vsl_muted_milestone_${percent}_${embedId}`
    : `vsl_muted_milestone_${percent}`;
}

export function vslMutedReachedLabel(
  percent: number,
  durationSeconds: number | null
): string {
  if (
    durationSeconds === null ||
    !Number.isFinite(durationSeconds) ||
    durationSeconds <= 0
  ) {
    return `Muted — reached ${percent}%`;
  }
  const stamp = formatVslTimecode(vslSecondsAtPercent(percent, durationSeconds));
  return `Muted — reached ${percent}% (${stamp})`;
}

export function orderMilestoneActionId(
  token: string,
  percent: number,
  embedId: string | null
): string {
  return embedId
    ? `order_${token}_vsl_milestone_${percent}_${embedId}`
    : `order_${token}_vsl_milestone_${percent}`;
}

export function orderMutedMilestoneActionId(
  token: string,
  percent: number,
  embedId: string | null
): string {
  return embedId
    ? `order_${token}_vsl_muted_milestone_${percent}_${embedId}`
    : `order_${token}_vsl_muted_milestone_${percent}`;
}
