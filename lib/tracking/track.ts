import type { EventName } from "./events";

export function extractRouteParams(pathname: string): { token?: string; slug?: string } {
  try {
    const orderMatch = pathname.match(/^\/order\/([^/?#]+)/);
    if (orderMatch) {
      return { token: decodeURIComponent(orderMatch[1]) };
    }
    const appMatch = pathname.match(/^\/members\/app\/([^/?#]+)/);
    if (appMatch) {
      return { slug: decodeURIComponent(appMatch[1]) };
    }
    const membersMatch = pathname.match(/^\/members\/([^/?#]+)/);
    if (membersMatch) {
      const slug = decodeURIComponent(membersMatch[1]);
      if (slug !== "account" && slug !== "app") {
        return { slug };
      }
    }
  } catch {
    // Swallow any URL decoding error
  }
  return {};
}

function readViewport(): { width: number; height: number } | undefined {
  if (typeof window === "undefined") return undefined;
  return {
    width: window.innerWidth,
    height: window.innerHeight,
  };
}

function buildPayload(eventName: EventName, metadata: Record<string, unknown>) {
  const pathname = typeof window !== "undefined" ? window.location.pathname : "";
  const viewport = readViewport();
  const routeParams = pathname ? extractRouteParams(pathname) : {};

  return JSON.stringify({
    event_name: eventName,
    page_path: pathname || null,
    metadata: {
      ...(viewport ? { viewport } : {}),
      ...routeParams,
      ...metadata,
    },
  });
}

// Fire-and-forget: called from client components. Never awaited by
// callers, never throws, and never delays navigation — a failed or slow
// tracking call must never be able to break or block the page.
export function track(eventName: EventName, metadata: Record<string, unknown> = {}) {
  if (typeof window === "undefined") return;

  try {
    fetch("/api/track", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: buildPayload(eventName, metadata),
      keepalive: true,
    }).catch(() => {
      // Nothing user-facing depends on this succeeding.
    });
  } catch {
    // Swallow anything synchronous too
  }
}

// Used for page exit events (page_left) using navigator.sendBeacon where
// available so delivery is guaranteed even when closing the tab or window.
export function trackBeacon(eventName: EventName, metadata: Record<string, unknown> = {}) {
  if (typeof window === "undefined") return;

  try {
    const payload = buildPayload(eventName, metadata);
    let sent = false;

    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      const blob = new Blob([payload], { type: "application/json" });
      sent = navigator.sendBeacon("/api/track", blob);
    }

    if (!sent) {
      fetch("/api/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload,
        keepalive: true,
      }).catch(() => {});
    }
  } catch {
    // Tracking failures are always swallowed.
  }
}
