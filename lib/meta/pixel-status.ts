import { track, trackBeacon } from "@/lib/tracking/track";

const CHECK_DELAY_MS = 3000;
const TR_LOOKBACK_MS = 500;

type FbqStub = ((...args: unknown[]) => void) & {
  callMethod?: unknown;
};

type ScriptErrorKind = "blocked" | "timeout" | "other";

let scriptLoaded = false;
let scriptError: ScriptErrorKind | null = null;
let watchingScript = false;
let watchingTr = false;
const trStartTimes: number[] = [];

function isRealLibraryLoaded(): boolean {
  try {
    const fbq = window.fbq as FbqStub | undefined;
    return typeof fbq === "function" && typeof fbq.callMethod === "function";
  } catch {
    return false;
  }
}

function markScriptLoaded() {
  scriptLoaded = true;
  scriptError = null;
}

function attachScriptListeners(el: HTMLScriptElement) {
  if (el.dataset.ccPixelStatus === "1") return;
  el.dataset.ccPixelStatus = "1";
  el.addEventListener(
    "load",
    () => {
      markScriptLoaded();
    },
    { once: true }
  );
  el.addEventListener(
    "error",
    () => {
      if (scriptLoaded || isRealLibraryLoaded()) return;
      scriptError = "blocked";
    },
    { once: true }
  );
}

function findFbeventsScript(): HTMLScriptElement | null {
  const nodes = document.querySelectorAll("script[src]");
  for (const node of nodes) {
    if (!(node instanceof HTMLScriptElement)) continue;
    if (node.src.includes("fbevents.js")) return node;
  }
  return null;
}

function watchFbeventsScript() {
  if (watchingScript) return;
  watchingScript = true;

  try {
    if (isRealLibraryLoaded()) {
      markScriptLoaded();
    }

    const existing = findFbeventsScript();
    if (existing) attachScriptListeners(existing);

    const observer = new MutationObserver(() => {
      try {
        if (isRealLibraryLoaded()) markScriptLoaded();
        const el = findFbeventsScript();
        if (el) attachScriptListeners(el);
      } catch {
        // Detection must never throw.
      }
    });
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
    });
  } catch {
    watchingScript = false;
  }
}

function cookiePresent(name: string): boolean {
  try {
    const parts = document.cookie.split(";");
    const prefix = `${name}=`;
    for (const part of parts) {
      if (part.trim().startsWith(prefix)) return true;
    }
    return false;
  } catch {
    return false;
  }
}

function isFacebookTr(name: string): boolean {
  return name.includes("facebook.com/tr");
}

function watchTrEntries() {
  if (watchingTr) return;
  watchingTr = true;
  try {
    const observer = new PerformanceObserver((list) => {
      try {
        for (const entry of list.getEntries()) {
          if (isFacebookTr(entry.name)) trStartTimes.push(entry.startTime);
        }
      } catch {
        // Detection must never throw.
      }
    });
    observer.observe({ type: "resource", buffered: true });
  } catch {
    watchingTr = false;
  }
}

function pageviewSent(viewStartedAt: number): boolean {
  const floor = Math.max(0, viewStartedAt - TR_LOOKBACK_MS);
  try {
    for (const startTime of trStartTimes) {
      if (startTime >= floor) return true;
    }
    const entries = performance.getEntriesByType("resource");
    for (const entry of entries) {
      if (
        typeof entry.name === "string" &&
        isFacebookTr(entry.name) &&
        entry.startTime >= floor
      ) {
        return true;
      }
    }
  } catch {
    // Resource Timing can be missing or throw; treat as not sent.
  }
  return false;
}

function secondsWaited(viewStartedAt: number): number {
  try {
    return Math.round((performance.now() - viewStartedAt) / 100) / 10;
  } catch {
    return 0;
  }
}

function errorKindFor(reason: "timer" | "hide"): ScriptErrorKind {
  if (scriptError === "blocked") return "blocked";
  if (reason === "timer") return "timeout";
  return "other";
}

function sendPixelStatus(
  viewStartedAt: number,
  reason: "timer" | "hide",
  viaBeacon: boolean
) {
  try {
    if (isRealLibraryLoaded()) markScriptLoaded();

    const loaded = scriptLoaded || isRealLibraryLoaded();
    const metadata: Record<string, unknown> = {
      script_loaded: loaded,
      pageview_sent: pageviewSent(viewStartedAt),
      fbp_cookie: cookiePresent("_fbp"),
      fbc_cookie: cookiePresent("_fbc"),
      seconds_waited: secondsWaited(viewStartedAt),
    };
    if (!loaded) {
      metadata.error_kind = errorKindFor(reason);
    }

    if (viaBeacon) {
      trackBeacon("pixel_status", metadata);
    } else {
      track("pixel_status", metadata);
    }
  } catch {
    // Never throw from pixel outcome tracking.
  }
}

/**
 * Once per funnel page view: wait ~3s or page hide, then record pixel_status.
 * Returns a cleanup that sends on SPA navigation if the timer has not fired.
 */
export function startPixelStatusCheck(): () => void {
  let sent = false;
  let timerId: number | undefined;
  const viewStartedAt = performance.now();

  const send = (reason: "timer" | "hide") => {
    if (sent) return;
    sent = true;
    if (timerId !== undefined) {
      window.clearTimeout(timerId);
      timerId = undefined;
    }
    sendPixelStatus(viewStartedAt, reason, reason === "hide");
  };

  try {
    watchFbeventsScript();
    watchTrEntries();

    const onPageHide = () => send("hide");
    const onVisibilityChange = () => {
      try {
        if (document.visibilityState === "hidden") send("hide");
      } catch {
        send("hide");
      }
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", onPageHide);

    timerId = window.setTimeout(() => send("timer"), CHECK_DELAY_MS);

    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", onPageHide);
      send("hide");
    };
  } catch {
    return () => {};
  }
}
