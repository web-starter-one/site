"use client";

import Script from "next/script";
import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import {
  getMetaPixelId,
  isMetaPixelAdvancedMatchingPath,
  isMetaPixelFunnelPath,
} from "@/lib/meta/config";
import { newPixelEventId } from "@/lib/meta/pixel-event-id";
import { startPixelStatusCheck } from "@/lib/meta/pixel-status";

declare global {
  interface Window {
    fbq?: (
      command: string,
      eventOrId: string,
      params?: Record<string, unknown>,
      options?: { eventID?: string },
    ) => void;
    _fbq?: unknown;
  }
}

function trackPixel(
  event: string,
  params?: Record<string, unknown> | null
) {
  if (typeof window.fbq !== "function") return;
  window.fbq("track", event, params ?? {}, { eventID: newPixelEventId() });
}

/**
 * Meta Pixel base code — public funnel routes only.
 * Other members/admin routes never mount the script.
 * Unset NEXT_PUBLIC_META_PIXEL_ID → renders nothing.
 *
 * hashedEmail: SHA-256 of the signed-in buyer's email, only on checkout /
 * order / thank-you. Never on the sales page.
 */
export default function MetaPixel({
  hashedEmail = null,
}: {
  hashedEmail?: string | null;
}) {
  const pixelId = getMetaPixelId();
  const pathname = usePathname() ?? "";
  const onFunnel = isMetaPixelFunnelPath(pathname);
  const previousPathRef = useRef<string | null>(null);
  const advancedMatching =
    Boolean(hashedEmail) && isMetaPixelAdvancedMatchingPath(pathname);

  useEffect(() => {
    if (!pixelId || !onFunnel) return;
    if (!advancedMatching || typeof window.fbq !== "function") return;
    window.fbq("init", pixelId, { em: hashedEmail });
  }, [pixelId, onFunnel, advancedMatching, hashedEmail]);

  useEffect(() => {
    if (!pixelId || !onFunnel) return;
    try {
      return startPixelStatusCheck();
    } catch {
      return undefined;
    }
  }, [pixelId, onFunnel, pathname]);

  useEffect(() => {
    if (!pixelId || !onFunnel) {
      previousPathRef.current = pathname;
      return;
    }

    const prev = previousPathRef.current;
    previousPathRef.current = pathname;

    if (prev === null || prev === pathname) return;
    if (!isMetaPixelFunnelPath(prev)) return;
    if (typeof window.fbq !== "function") return;

    trackPixel("PageView");
  }, [pathname, pixelId, onFunnel]);

  if (!pixelId || !onFunnel) return null;

  const initUser = advancedMatching && hashedEmail
    ? `, ${JSON.stringify({ em: hashedEmail })}`
    : "";

  return (
    <Script id="meta-pixel" strategy="afterInteractive">{`
!function(f,b,e,v,n,t,s)
{if(f.fbq)return;n=f.fbq=function(){n.callMethod?
n.callMethod.apply(n,arguments):n.queue.push(arguments)};
if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
n.queue=[];t=b.createElement(e);t.async=!0;
t.src=v;s=b.getElementsByTagName(e)[0];
s.parentNode.insertBefore(t,s)}(window, document,'script',
'https://connect.facebook.net/en_US/fbevents.js');
fbq('set', 'autoConfig', 'false', ${JSON.stringify(pixelId)});
fbq('init', ${JSON.stringify(pixelId)}${initUser});
fbq('track', 'PageView', {}, { eventID: (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now()) });
    `}</Script>
  );
}
