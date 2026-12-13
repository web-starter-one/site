// Fire-and-forget from the sales page. Never awaited, never throws, never
// delays playback — same rule as track() and recordAiUsage.

const sentThisPage = new Set<string>();

export function reportVslDuration(embedId: string, durationSeconds: number) {
  if (typeof window === "undefined") return;
  if (!embedId || !Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    return;
  }
  if (sentThisPage.has(embedId)) return;
  sentThisPage.add(embedId);

  try {
    fetch("/api/vsl-duration", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        embed_id: embedId,
        duration_seconds: durationSeconds,
      }),
      keepalive: true,
    }).catch(() => {
      // Nothing user-facing depends on this succeeding.
    });
  } catch {
    // Swallow anything synchronous too.
  }
}
