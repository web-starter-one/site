"use client";

import { useEffect, useRef } from "react";
import { track } from "@/lib/tracking/track";
import { VSL_MILESTONE_PERCENTS, offerRevealSeconds } from "@/lib/sales/vsl-playback";
import { reportVslDuration } from "@/lib/sales/report-vsl-duration";
import { registerActiveVideoSource, getActiveVideoState } from "@/lib/tracking/video-state";

// offerRevealSeconds is the later absolute timestamp (seconds into the
// video). Percents live in vsl-playback.ts so the admin report's labels
// stay on the same marks the player fires.
const VSL_PLAYBACK_MARKS = {
  percents: VSL_MILESTONE_PERCENTS,
  offerRevealSeconds,
};

type VidalyticsPlayer = {
  on: (event: string, cb: (...args: unknown[]) => void) => void;
  off: (event: string, cb: (...args: unknown[]) => void) => void;
  currentTime?: ((value?: number) => number) | number;
  duration?: (() => number) | number;
  muted?: ((value?: boolean) => boolean) | boolean;
  volume?: ((value?: number) => number) | number;
  mediaElement?: HTMLMediaElement;
};

type VidalyticsWindow = Window & {
  getVidalyticsPlayer?: (embedElementId: string) => Promise<unknown>;
  _vidalytics?: {
    embeds?: Record<string, Record<string, unknown>>;
  };
};

function installGetVidalyticsPlayer() {
  if (typeof window === "undefined") return;
  const v = window as VidalyticsWindow;
  if (typeof v.getVidalyticsPlayer === "function") return;

  // Vendor snippet from https://player-docs.vidalytics.com/api/getting-started
  // — watches `_vidalytics.embeds[id].player` until the embed assigns it.
  const a = "_vidalytics";
  const p = "embeds";
  const i = "player";
  v.getVidalyticsPlayer = (n: string) => {
    v[a] = v[a] || {};
    v[a][p] = v[a][p] || {};
    const d = (v[a][p][n] = v[a][p][n] || {});
    return new Promise((resolve) => {
      if (d[i]) {
        resolve(d[i]);
        return;
      }
      let current: unknown;
      Object.defineProperty(d, i, {
        configurable: true,
        get: () => current,
        set(value: unknown) {
          current = value;
          resolve(value);
        },
      });
    });
  };
}

if (typeof window !== "undefined") {
  installGetVidalyticsPlayer();
}

function asPlayer(value: unknown): VidalyticsPlayer | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.on !== "function" || typeof candidate.off !== "function") {
    return null;
  }
  return value as VidalyticsPlayer;
}

function finiteSeconds(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

// Bundle: currentTime(e){ … return this.mediaElement.currentTime } and
// duration(){ … t=this.mediaElement.duration }. Detaching the method
// (player.currentTime()) without `this` made every read return null.
function fromAccessor(owner: unknown, key: string): number | null {
  if (!owner || typeof owner !== "object") return null;
  const value = (owner as Record<string, unknown>)[key];
  if (typeof value === "function") {
    try {
      return finiteSeconds(value.call(owner));
    } catch {
      return null;
    }
  }
  return finiteSeconds(value);
}

// Bundle: proxyNativeMediaEvents → this.trigger(name, nativeEvent).
// timeupdate's first argument is the HTMLMediaElement Event; position
// is event.target.currentTime (property), not a field on Event.
function fromTimeupdatePayload(
  payload: unknown,
  key: "currentTime" | "duration"
): number | null {
  if (!payload || typeof payload !== "object") return null;
  const rec = payload as Record<string, unknown>;
  const direct = finiteSeconds(rec[key]);
  if (direct !== null) return direct;
  return fromAccessor(rec.target, key);
}

function mediaElementOf(player: unknown): unknown {
  if (!player || typeof player !== "object") return null;
  return (player as Record<string, unknown>).mediaElement ?? null;
}

function readPosition(player: unknown, payload?: unknown): number | null {
  return (
    fromTimeupdatePayload(payload, "currentTime") ??
    fromAccessor(player, "currentTime") ??
    fromAccessor(mediaElementOf(player), "currentTime")
  );
}

function readDuration(player: unknown, payload?: unknown): number | null {
  return (
    fromTimeupdatePayload(payload, "duration") ??
    fromAccessor(player, "duration") ??
    fromAccessor(mediaElementOf(player), "duration")
  );
}

function readMutedState(player: unknown, payload?: unknown): boolean | null {
  if (payload && typeof payload === "object") {
    const rec = payload as Record<string, unknown>;
    if (typeof rec.muted === "boolean") return rec.muted;
    const target = rec.target as Record<string, unknown> | undefined;
    if (target && typeof target.muted === "boolean") return target.muted;
  }
  if (player && typeof player === "object") {
    const p = player as Record<string, unknown>;
    if (typeof p.muted === "function") {
      try {
        const val = (p.muted as () => unknown)();
        if (typeof val === "boolean") return val;
      } catch {
        // Method threw
      }
    } else if (typeof p.muted === "boolean") {
      return p.muted;
    }
    const media = p.mediaElement as Record<string, unknown> | undefined;
    if (media && typeof media.muted === "boolean") return media.muted;
  }
  return null;
}

function readVolumeState(player: unknown, payload?: unknown): number | null {
  if (payload && typeof payload === "object") {
    const rec = payload as Record<string, unknown>;
    if (typeof rec.volume === "number") return rec.volume;
    const target = rec.target as Record<string, unknown> | undefined;
    if (target && typeof target.volume === "number") return target.volume;
  }
  if (player && typeof player === "object") {
    const p = player as Record<string, unknown>;
    if (typeof p.volume === "function") {
      try {
        const val = (p.volume as () => unknown)();
        if (typeof val === "number") return val;
      } catch {
        // Method threw
      }
    } else if (typeof p.volume === "number") {
      return p.volume;
    }
    const media = p.mediaElement as Record<string, unknown> | undefined;
    if (media && typeof media.volume === "number") return media.volume;
  }
  return null;
}

function isExplicitlyUnmuted(player: unknown, payload?: unknown): boolean {
  const muted = readMutedState(player, payload);
  if (muted === false) {
    const vol = readVolumeState(player, payload);
    if (vol !== null && vol === 0) return false;
    return true;
  }
  return false;
}

function listen(
  player: VidalyticsPlayer,
  event: string,
  handlers: Array<{ event: string; cb: (...args: unknown[]) => void }>,
  cb: (...args: unknown[]) => void
) {
  try {
    player.on(event, cb);
    handlers.push({ event, cb });
  } catch {
    // Event name not available on this player — leave it unrecorded.
  }
}

export default function SalesEngagementTracker({
  embedId,
  token,
  page = token ? "order" : "sales",
  productKey,
}: {
  embedId: string;
  token?: string;
  page?: "sales" | "order" | "members";
  productKey?: string;
}) {
  const landingTimeRef = useRef<number>(Date.now());

  useEffect(() => {
    let cancelled = false;
    const handlers: Array<{ event: string; cb: (...args: unknown[]) => void }> = [];
    let player: VidalyticsPlayer | null = null;
    let unregisterSource: (() => void) | null = null;
    let cleanupMedia: (() => void) | null = null;

    installGetVidalyticsPlayer();
    const getPlayer = (window as VidalyticsWindow).getVidalyticsPlayer;
    if (typeof getPlayer !== "function") return;

    const embedElementId = `vidalytics_embed_${embedId}`;

    const eventMeta = (extra: Record<string, unknown> = {}) => ({
      embed_id: embedId,
      page,
      ...(token ? { token } : {}),
      ...(productKey ? { product_key: productKey } : {}),
      ...extra,
    });

    getPlayer(embedElementId)
      .then((raw) => {
        if (cancelled) return;
        player = asPlayer(raw);
        if (!player) return;

        let isPlaying = false;

        unregisterSource = registerActiveVideoSource({
          getPosition: () => readPosition(player),
          getMuted: () => readMutedState(player),
          getPlaying: () => isPlaying,
          getDuration: () => readDuration(player),
        });

        const firedMilestones = new Set<number>();
        const firedMutedMilestones = new Set<number>();
        let unmuted = false;
        // Unmute restarts this player from zero. Stay false until playback
        // is actually back near the start so leftover muted-autoplay
        // timeupdate cannot count as the viewer's watch.
        let measuring = false;
        let measuringMuted = false;
        let completed = false;
        let ctaShown = false;
        let seeking = false;
        let lastTime = 0;
        let lastMutedTime = 0;

        const markSeeking = () => {
          seeking = true;
        };
        const markSeeked = () => {
          seeking = false;
          const pos = readPosition(player);
          lastTime = pos ?? lastTime;
          lastMutedTime = pos ?? lastMutedTime;
          if (unmuted && !measuring && lastTime <= 1.5) {
            measuring = true;
          }
          if (!unmuted && !measuringMuted && lastMutedTime <= 1.5) {
            measuringMuted = true;
          }
        };

        const triggerUnmuted = (payload?: unknown) => {
          if (unmuted) return;
          unmuted = true;
          firedMilestones.clear();
          lastTime = 0;
          measuring = false;
          const pos = readPosition(player, payload);
          const video_time = pos !== null ? Math.round(pos * 10) / 10 : null;
          const unmutedEvent = page === "members" ? "members_video_unmuted" : "vsl_unmuted";
          track(unmutedEvent, eventMeta({ video_time }));
        };

        const handlePlay = (payload?: unknown) => {
          if (seeking) return;
          if (!isPlaying) {
            isPlaying = true;
            const pos = readPosition(player, payload);
            const video_time = pos !== null ? Math.round(pos * 10) / 10 : null;
            const eventName =
              page === "members"
                ? "members_video_played"
                : token
                  ? "order_video_played"
                  : "sales_video_played";
            track(eventName, eventMeta({ video_time }));
          }
        };

        const handlePause = (payload?: unknown) => {
          if (seeking) return;
          if (isPlaying) {
            isPlaying = false;
            const pos = readPosition(player, payload);
            const video_time = pos !== null ? Math.round(pos * 10) / 10 : null;
            const eventName =
              page === "members"
                ? "members_video_paused"
                : token
                  ? "order_video_paused"
                  : "sales_video_paused";
            track(eventName, eventMeta({ video_time }));
          }
        };

        listen(player, "play", handlers, handlePlay);
        listen(player, "pause", handlers, handlePause);

        const media = player.mediaElement;
        if (media && typeof media.addEventListener === "function") {
          media.addEventListener("play", handlePlay);
          media.addEventListener("pause", handlePause);
          cleanupMedia = () => {
            try {
              media.removeEventListener("play", handlePlay);
              media.removeEventListener("pause", handlePause);
            } catch {
              // Ignore
            }
          };
        }

        listen(player, "unmute", handlers, (payload) => {
          triggerUnmuted(payload);
        });

        listen(player, "volumechange", handlers, (payload) => {
          if (unmuted) return;
          if (isExplicitlyUnmuted(player, payload)) {
            triggerUnmuted(payload);
          }
        });

        listen(player, "seeking", handlers, markSeeking);
        listen(player, "seeking:internal", handlers, markSeeking);
        listen(player, "seeked", handlers, markSeeked);
        listen(player, "seeked:internal", handlers, markSeeked);

        listen(player, "timeupdate", handlers, (payload) => {
          if (!player) return;
          const duration = readDuration(player, payload);
          if (duration !== null) {
            reportVslDuration(embedId, duration);
          }
          if (!unmuted) {
            if (isExplicitlyUnmuted(player, payload)) {
              triggerUnmuted();
            }
          }
          if (!unmuted) {
            if (seeking) return;
            const current = readPosition(player, payload);
            if (current === null || duration === null || duration === 0) return;

            if (!measuringMuted) {
              if (current > 1.5) return;
              measuringMuted = true;
              lastMutedTime = current;
              return;
            }

            for (const percent of VSL_PLAYBACK_MARKS.percents) {
              if (firedMutedMilestones.has(percent)) continue;
              const mark = duration * (percent / 100);
              if (lastMutedTime < mark && current >= mark) {
                firedMutedMilestones.add(percent);
                const mutedMilestoneEvent =
                  page === "members" ? "members_video_muted_milestone" : "vsl_muted_milestone";
                track(
                  mutedMilestoneEvent,
                  eventMeta({
                    percent,
                    elapsed_seconds: Math.floor(current),
                  })
                );
              }
            }
            lastMutedTime = current;
            return;
          }

          if (seeking) return;
          const current = readPosition(player, payload);
          if (current === null || duration === null || duration === 0) return;

          if (!measuring) {
            if (current > 1.5) return;
            measuring = true;
            lastTime = current;
            return;
          }

          for (const percent of VSL_PLAYBACK_MARKS.percents) {
            if (firedMilestones.has(percent)) continue;
            const mark = duration * (percent / 100);
            if (lastTime < mark && current >= mark) {
              firedMilestones.add(percent);
              const milestoneEvent =
                page === "members" ? "members_video_milestone" : "vsl_milestone";
              track(
                milestoneEvent,
                eventMeta({
                  percent,
                  elapsed_seconds: Math.floor(current),
                })
              );
            }
          }
          lastTime = current;
        });

        // Honest complete: ended is not enough — seeking to the last
        // second also fires ended. Only count it if playback itself
        // already recorded the 95% milestone in this page view.
        listen(player, "ended", handlers, () => {
          isPlaying = false;
          if (completed || seeking) return;
          if (!firedMilestones.has(95)) return;
          completed = true;
          const completedEvent =
            page === "members" ? "members_video_completed" : "vsl_completed";
          track(completedEvent, eventMeta());
        });

        listen(player, "cta:show", handlers, () => {
          if (ctaShown) return;
          ctaShown = true;
          track("vsl_cta_shown", eventMeta());
        });

        listen(player, "cta:click", handlers, () => {
          track("vsl_cta_clicked", eventMeta());
        });
      })
      .catch(() => {
        // Player API never became available — page still works.
      });

    return () => {
      cancelled = true;
      unregisterSource?.();
      cleanupMedia?.();
      if (!player) return;
      for (const { event, cb } of handlers) {
        try {
          player.off(event, cb);
        } catch {
          // Ignore teardown failures.
        }
      }
    };
  }, [embedId, token, page, productKey]);

  useEffect(() => {
    if (token || page === "members") return;
    const seen = new Set<string>();
    const nodes = document.querySelectorAll("[data-track-section]");
    if (nodes.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const section = entry.target.getAttribute("data-track-section");
          if (!section || seen.has(section)) continue;
          seen.add(section);
          const seconds_since_landing = Math.max(
            0,
            Math.round((Date.now() - landingTimeRef.current) / 1000)
          );
          track("section_viewed", { section, seconds_since_landing });
          observer.unobserve(entry.target);
        }
      },
      { threshold: 0 }
    );

    nodes.forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, [token, page]);

  useEffect(() => {
    if (token || page === "members") return;
    const onClick = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const controlEl = target.closest("[data-buy-control]");
      if (!controlEl) return;
      const control = controlEl.getAttribute("data-buy-control");
      if (!control) return;

      const videoState = getActiveVideoState();
      const scrollY = window.scrollY || document.documentElement.scrollTop;
      const scrollable =
        Math.max(
          document.documentElement.scrollHeight,
          document.body.scrollHeight
        ) - window.innerHeight;
      const scroll_depth_percent =
        scrollable > 0
          ? Math.min(100, Math.max(0, Math.round((scrollY / scrollable) * 100)))
          : 100;
      const seconds_since_landing = Math.max(
        0,
        Math.round((Date.now() - landingTimeRef.current) / 1000)
      );

      track("buy_clicked", {
        control,
        video_time: videoState.video_time,
        muted: videoState.muted,
        playing: videoState.playing,
        scroll_depth_percent,
        seconds_since_landing,
      });
    };

    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [token, page]);

  return null;
}
