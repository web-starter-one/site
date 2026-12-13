"use client";

import { useEffect, useRef } from "react";
import { track } from "@/lib/tracking/track";
import { getActiveVideoTime } from "@/lib/tracking/video-state";

/** Same query as the landscape expand in sales-page.module.css. */
const PHONE_LANDSCAPE =
  "(orientation: landscape) and (hover: none) and (pointer: coarse)";

/**
 * LANDSCAPE-HEIGHT-REMEASURE
 *
 * `100dvh` does not always catch the URL-bar collapse after rotate, and
 * Vidalytics only reflows on a window `resize` (same as the old sticky
 * wrapper). Size the theater + player to visualViewport.height and dispatch
 * that event whenever the visible height changes.
 */
export default function SalesLandscapeFill() {
  const anchorRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const theater = anchorRef.current?.parentElement;
    const player = theater?.firstElementChild as HTMLElement | null;
    if (!theater || !player) return;

    const theaterEl = theater;
    const playerEl = player;

    const mq = window.matchMedia(PHONE_LANDSCAPE);
    const vv = window.visualViewport;
    let raf = 0;
    let lastH = 0;
    let filling = false;

    function apply() {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        if (!mq.matches) {
          if (!filling) return;
          filling = false;
          lastH = 0;
          theaterEl.style.height = "";
          playerEl.style.height = "";
          window.dispatchEvent(new Event("resize"));
          const video_time = getActiveVideoTime();
          track("sales_landscape_exited", { video_time });
          return;
        }
        const h = vv?.height ?? window.innerHeight;
        if (filling && h === lastH) return;
        if (!filling) {
          const video_time = getActiveVideoTime();
          track("sales_landscape_entered", { video_time });
        }
        filling = true;
        lastH = h;
        theaterEl.style.height = `${h}px`;
        playerEl.style.height = `${h}px`;
        window.dispatchEvent(new Event("resize"));
      });
    }

    mq.addEventListener("change", apply);
    window.addEventListener("orientationchange", apply);
    vv?.addEventListener("resize", apply);
    vv?.addEventListener("scroll", apply);
    apply();

    return () => {
      cancelAnimationFrame(raf);
      mq.removeEventListener("change", apply);
      window.removeEventListener("orientationchange", apply);
      vv?.removeEventListener("resize", apply);
      vv?.removeEventListener("scroll", apply);
      theaterEl.style.height = "";
      playerEl.style.height = "";
    };
  }, []);

  return <span ref={anchorRef} hidden aria-hidden="true" />;
}
