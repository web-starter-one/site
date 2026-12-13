"use client";

import { useEffect, useRef } from "react";
import { track } from "@/lib/tracking/track";
import { getActiveVideoTime } from "@/lib/tracking/video-state";
import { CloseIcon } from "./icons";
import styles from "./sales-page.module.css";

const PHONE = "(hover: none) and (pointer: coarse)";
const PHONE_LANDSCAPE =
  "(orientation: landscape) and (hover: none) and (pointer: coarse)";

export default function StickyVslClose() {
  const btnRef = useRef<HTMLButtonElement>(null);
  const releasedRef = useRef(false);

  useEffect(() => {
    const theater = btnRef.current?.parentElement;
    if (!theater) return;
    const theaterEl = theater;
    const phoneMq = window.matchMedia(PHONE);
    const landscapeMq = window.matchMedia(PHONE_LANDSCAPE);

    function sync() {
      if (!phoneMq.matches || landscapeMq.matches) {
        theaterEl.classList.remove(styles.theaterStuck);
        return;
      }
      if (releasedRef.current && window.scrollY <= 0) {
        releasedRef.current = false;
        theaterEl.classList.remove(styles.theaterReleased);
      }
      if (releasedRef.current) {
        theaterEl.classList.remove(styles.theaterStuck);
        return;
      }
      theaterEl.classList.toggle(
        styles.theaterStuck,
        theaterEl.getBoundingClientRect().top <= 0
      );
    }

    window.addEventListener("scroll", sync, { passive: true });
    phoneMq.addEventListener("change", sync);
    landscapeMq.addEventListener("change", sync);
    sync();
    return () => {
      window.removeEventListener("scroll", sync);
      phoneMq.removeEventListener("change", sync);
      landscapeMq.removeEventListener("change", sync);
      theaterEl.classList.remove(styles.theaterStuck, styles.theaterReleased);
    };
  }, []);

  function dismiss() {
    releasedRef.current = true;
    const theater = btnRef.current?.parentElement;
    if (!theater) return;
    theater.classList.remove(styles.theaterStuck);
    theater.classList.add(styles.theaterReleased);

    const video_time = getActiveVideoTime();
    track("sales_sticky_video_closed", { video_time });
  }

  return (
    <button
      ref={btnRef}
      type="button"
      className={styles.stickyVslClose}
      aria-label="Stop sticking video"
      onClick={dismiss}
    >
      <CloseIcon />
    </button>
  );
}
