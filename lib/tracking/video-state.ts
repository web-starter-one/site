// Shared video player state reader across sales and order page components.
// Tracking failures or missing player instances are always swallowed and return null.

type VideoStateSource = {
  getPosition: () => number | null;
  getMuted: () => boolean | null;
  getPlaying: () => boolean | null;
  getDuration: () => number | null;
};

let activeSource: VideoStateSource | null = null;

export function registerActiveVideoSource(source: VideoStateSource): () => void {
  activeSource = source;
  return () => {
    if (activeSource === source) {
      activeSource = null;
    }
  };
}

function fromVidalyticsWindow(): {
  videoTime: number | null;
  muted: boolean | null;
  playing: boolean | null;
} {
  if (typeof window === "undefined") {
    return { videoTime: null, muted: null, playing: null };
  }
  try {
    const v = window as unknown as {
      _vidalytics?: {
        embeds?: Record<string, { player?: Record<string, unknown> }>;
      };
    };
    const embeds = v._vidalytics?.embeds;
    if (!embeds || typeof embeds !== "object") {
      return { videoTime: null, muted: null, playing: null };
    }
    for (const key of Object.keys(embeds)) {
      const p = embeds[key]?.player;
      if (!p) continue;

      let currentTime: number | null = null;
      if (typeof p.currentTime === "function") {
        try {
          currentTime = p.currentTime() as number;
        } catch {
          // Ignore
        }
      } else if (typeof p.currentTime === "number") {
        currentTime = p.currentTime;
      }

      const media = p.mediaElement as HTMLMediaElement | undefined;
      if (currentTime === null && media && typeof media.currentTime === "number") {
        currentTime = media.currentTime;
      }

      if (currentTime !== null && Number.isFinite(currentTime) && currentTime >= 0) {
        let muted: boolean | null = null;
        if (typeof p.muted === "function") {
          try {
            muted = Boolean(p.muted());
          } catch {
            // Ignore
          }
        } else if (typeof p.muted === "boolean") {
          muted = p.muted;
        } else if (media && typeof media.muted === "boolean") {
          muted = media.muted;
        }

        let playing: boolean | null = null;
        if (media) {
          playing = !media.paused && !media.ended;
        }

        return {
          videoTime: Math.round(currentTime * 10) / 10,
          muted,
          playing,
        };
      }
    }
  } catch {
    // Ignore
  }
  return { videoTime: null, muted: null, playing: null };
}

export function getActiveVideoTime(): number | null {
  try {
    if (activeSource) {
      const pos = activeSource.getPosition();
      if (pos !== null && Number.isFinite(pos) && pos >= 0) {
        return Math.round(pos * 10) / 10;
      }
    }
    return fromVidalyticsWindow().videoTime;
  } catch {
    return null;
  }
}

export function getActiveVideoState(): {
  video_time: number | null;
  muted: boolean | null;
  playing: boolean | null;
} {
  try {
    if (activeSource) {
      const pos = activeSource.getPosition();
      return {
        video_time: pos !== null && Number.isFinite(pos) && pos >= 0 ? Math.round(pos * 10) / 10 : null,
        muted: activeSource.getMuted(),
        playing: activeSource.getPlaying(),
      };
    }
    const fallback = fromVidalyticsWindow();
    return {
      video_time: fallback.videoTime,
      muted: fallback.muted,
      playing: fallback.playing,
    };
  } catch {
    return {
      video_time: null,
      muted: null,
      playing: null,
    };
  }
}
