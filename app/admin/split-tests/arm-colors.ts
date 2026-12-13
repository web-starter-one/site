/**
 * Analysis-tool palette for split-test arms — chosen for legibility on the
 * white admin cards and colorblind-safe tell-apart (blue vs amber).
 * Not the brand orange. Axes/grid use neutral greys.
 */
export const ARM_COLORS = ["#2563EB", "#D97706"] as const;

export const CHART_NEUTRAL = {
  grid: "rgba(17, 24, 39, 0.08)",
  axis: "rgba(17, 24, 39, 0.2)",
  axisText: "#6b7280",
  zero: "rgba(17, 24, 39, 0.3)",
  track: "rgba(17, 24, 39, 0.08)",
  noDataBar: "rgba(17, 24, 39, 0.18)",
  tooltipBg: "#ffffff",
  tooltipBorder: "#c3c9d4",
  tooltipText: "#111827",
} as const;

export function armColor(index: number): string {
  return ARM_COLORS[index % ARM_COLORS.length];
}
