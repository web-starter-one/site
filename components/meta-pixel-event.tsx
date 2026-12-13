"use client";

import { useEffect } from "react";
import { getMetaPixelId } from "@/lib/meta/config";
import { newPixelEventId } from "@/lib/meta/pixel-event-id";

type Props = {
  event: string;
  /** When set, fire at most once per browser tab session for this key. */
  oncePerSessionKey?: string;
  /**
   * When set with oncePerSessionKey, the stored value is a timestamp and
   * the event may fire again after this many ms. Without it, any stored
   * value blocks for the rest of the tab session.
   */
  oncePerSessionTtlMs?: number;
  params?: Record<string, unknown>;
};

function isSessionGuardActive(
  key: string,
  ttlMs: number | undefined
): boolean {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return false;
    if (ttlMs == null) return true;
    const ts = Number(raw);
    if (!Number.isFinite(ts)) return false;
    return Date.now() - ts < ttlMs;
  } catch {
    return false;
  }
}

function writeSessionGuard(key: string, ttlMs: number | undefined): void {
  try {
    sessionStorage.setItem(
      key,
      ttlMs == null ? "1" : String(Date.now())
    );
  } catch {
    /* ignore */
  }
}

/**
 * Fires a standard Meta Pixel event after fbq is available.
 * No-op when NEXT_PUBLIC_META_PIXEL_ID is unset.
 */
export default function MetaPixelEvent({
  event,
  oncePerSessionKey,
  oncePerSessionTtlMs,
  params,
}: Props) {
  const paramsKey = params ? JSON.stringify(params) : "";

  useEffect(() => {
    if (!getMetaPixelId()) return;

    if (
      oncePerSessionKey &&
      isSessionGuardActive(oncePerSessionKey, oncePerSessionTtlMs)
    ) {
      return;
    }

    const parsedParams = paramsKey
      ? (JSON.parse(paramsKey) as Record<string, unknown>)
      : null;

    const fire = () => {
      if (typeof window.fbq !== "function") return false;

      if (
        oncePerSessionKey &&
        isSessionGuardActive(oncePerSessionKey, oncePerSessionTtlMs)
      ) {
        return true;
      }

      if (parsedParams) {
        window.fbq("track", event, parsedParams, {
          eventID: newPixelEventId(),
        });
      } else {
        window.fbq("track", event, {}, { eventID: newPixelEventId() });
      }

      if (oncePerSessionKey) {
        writeSessionGuard(oncePerSessionKey, oncePerSessionTtlMs);
      }
      return true;
    };

    if (fire()) return;

    const started = Date.now();
    const timer = window.setInterval(() => {
      if (fire() || Date.now() - started > 8000) {
        window.clearInterval(timer);
      }
    }, 200);

    return () => window.clearInterval(timer);
  }, [event, oncePerSessionKey, oncePerSessionTtlMs, paramsKey]);

  return null;
}
