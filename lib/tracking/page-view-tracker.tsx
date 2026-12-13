"use client";

import { useEffect, useRef } from "react";
import { track, trackBeacon } from "./track";

const MAX_PAGE_ERRORS = 3;

// Drop this into any page to handle:
// 1. page_view on mount.
// 2. Continuous scroll depth & page_left (via sendBeacon on pagehide/hide/navigation).
// 3. Global client error tracking (page_error, rate-limited to 3 per view).
export default function PageViewTracker() {
  const startTimeRef = useRef<number>(0);
  const maxScrollDepthRef = useRef<number>(0);
  const hasLeftRef = useRef<boolean>(false);
  const errorCountRef = useRef<number>(0);

  useEffect(() => {
    track("page_view");
    startTimeRef.current = Date.now();
    hasLeftRef.current = false;
    errorCountRef.current = 0;

    function updateScrollDepth() {
      try {
        const scrollY = window.scrollY || document.documentElement.scrollTop;
        const scrollable =
          Math.max(
            document.documentElement.scrollHeight,
            document.body.scrollHeight
          ) - window.innerHeight;
        const currentDepth =
          scrollable > 0
            ? Math.min(100, Math.max(0, Math.round((scrollY / scrollable) * 100)))
            : 100;
        if (currentDepth > maxScrollDepthRef.current) {
          maxScrollDepthRef.current = currentDepth;
        }
      } catch {
        // Swallow
      }
    }
    updateScrollDepth();
    window.addEventListener("scroll", updateScrollDepth, { passive: true });

    function triggerPageLeft(exitType: "hide" | "navigation") {
      if (hasLeftRef.current) return;
      hasLeftRef.current = true;

      updateScrollDepth();
      const secondsOnPage = Math.max(
        0,
        Math.round((Date.now() - startTimeRef.current) / 1000)
      );

      trackBeacon("page_left", {
        seconds_on_page: secondsOnPage,
        max_scroll_depth_percent: maxScrollDepthRef.current,
        exit_type: exitType,
        was_hidden: exitType === "hide",
      });
    }

    function onVisibilityChange() {
      if (document.visibilityState === "hidden") {
        triggerPageLeft("hide");
      }
    }

    function onPageHide() {
      triggerPageLeft("navigation");
    }

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", onPageHide);

    function reportError(rawMessage: unknown) {
      if (errorCountRef.current >= MAX_PAGE_ERRORS) return;
      errorCountRef.current += 1;

      const messageStr =
        typeof rawMessage === "string"
          ? rawMessage
          : rawMessage instanceof Error
            ? rawMessage.message
            : typeof (rawMessage as { message?: unknown })?.message === "string"
              ? (rawMessage as { message: string }).message
              : "Unknown error";

      const truncated = messageStr.trim().slice(0, 500);

      track("page_error", {
        message: truncated,
        path: window.location.pathname,
      });
    }

    function onError(event: ErrorEvent) {
      try {
        reportError(event.message || event.error);
      } catch {
        // Swallow
      }
    }

    function onUnhandledRejection(event: PromiseRejectionEvent) {
      try {
        reportError(event.reason);
      } catch {
        // Swallow
      }
    }

    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onUnhandledRejection);

    return () => {
      triggerPageLeft("navigation");
      window.removeEventListener("scroll", updateScrollDepth);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onUnhandledRejection);
    };
  }, []);

  return null;
}
