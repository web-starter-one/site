"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./sales-page.module.css";

// Native HTML5 player for the main product sales VSL.
// Fills the existing theater/player slot — same max-width / 16:9 box.
// Captions are forced to "showing" in JS until that sticks (browsers often
// ignore track default). After that, native controls own the toggle. A
// half-size accent play control covers the poster until playback starts.
// Native `controls` stay on at all times so the player reads as a normal
// content video; Chrome's centre overlay disc is hidden via CSS only.
export default function SalesVslPlayer({
  videoUrl,
  posterUrl,
  captionsUrl,
}: {
  videoUrl: string;
  posterUrl: string;
  captionsUrl: string;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [showPlayOverlay, setShowPlayOverlay] = useState(true);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    // Once we've successfully turned captions on, stop forcing — otherwise
    // the play event would turn them back on after the visitor disables them.
    let defaultCaptionsSettled = false;

    const isCaptionTrack = (track: TextTrack) =>
      track.kind === "captions" || track.kind === "subtitles";

    const enableCaptionsByDefault = () => {
      if (defaultCaptionsSettled) return;

      for (const track of video.textTracks) {
        if (isCaptionTrack(track) && track.mode !== "showing") {
          track.mode = "showing";
        }
      }

      if (
        [...video.textTracks].some(
          (track) => isCaptionTrack(track) && track.mode === "showing"
        )
      ) {
        defaultCaptionsSettled = true;
      }
    };

    const onAddTrack = () => {
      enableCaptionsByDefault();
    };

    video.textTracks.addEventListener("addtrack", onAddTrack);
    video.addEventListener("loadedmetadata", enableCaptionsByDefault);
    video.addEventListener("loadeddata", enableCaptionsByDefault);
    // Some browsers only expose a usable TextTrack after play begins.
    video.addEventListener("play", enableCaptionsByDefault);

    enableCaptionsByDefault();
    const retryId = window.setInterval(() => {
      enableCaptionsByDefault();
      if (defaultCaptionsSettled) window.clearInterval(retryId);
    }, 250);
    const retryStopId = window.setTimeout(() => window.clearInterval(retryId), 5000);

    return () => {
      window.clearInterval(retryId);
      window.clearTimeout(retryStopId);
      video.textTracks.removeEventListener("addtrack", onAddTrack);
      video.removeEventListener("loadedmetadata", enableCaptionsByDefault);
      video.removeEventListener("loadeddata", enableCaptionsByDefault);
      video.removeEventListener("play", enableCaptionsByDefault);
    };
  }, []);

  function handlePlayOverlayClick() {
    const video = videoRef.current;
    if (!video) return;
    void video.play().then(() => {
      setShowPlayOverlay(false);
    });
  }

  return (
    <div className={styles.player}>
      <video
        ref={videoRef}
        className={styles.video}
        data-vsl-player=""
        controls
        playsInline
        preload="metadata"
        poster={posterUrl}
        // No autoPlay — visitor starts playback; sound stays off until then.
        aria-label="Why Your Milk Foam Is Both Too Thick AND Too Thin — 4 minutes 34 seconds"
        onPlay={() => setShowPlayOverlay(false)}
      >
        <source src={videoUrl} type="video/mp4" />
        <track
          kind="captions"
          srcLang="en"
          label="English"
          src={captionsUrl}
          default
        />
      </video>

      {showPlayOverlay ? (
        <button
          type="button"
          className={styles.vslPlayBtn}
          onClick={handlePlayOverlayClick}
          aria-label="Play video"
        >
          <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M8 5.5v13l11-6.5z" fill="currentColor" />
          </svg>
        </button>
      ) : null}
    </div>
  );
}
