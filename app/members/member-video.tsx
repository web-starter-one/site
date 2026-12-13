import type { MemberVideo } from "@/lib/members/product-content";
import styles from "./members-area.module.css";

/**
 * KIT-028 (J55): a video's place in the members area. With the video's
 * address it shows the video; without one it shows the placeholder player,
 * drawn to look like a player the way the selling pages' is.
 */
export default function MemberVideoFrame({
  video,
  time = "0:00 / 12:30",
}: {
  video: MemberVideo;
  /** What the placeholder player's clock shows. */
  time?: string;
}) {
  const src = video.src?.trim();

  if (src) {
    return (
      <div className={styles.media}>
        <iframe
          src={src}
          title={video.title}
          allow="accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture;"
          allowFullScreen
        />
      </div>
    );
  }

  return (
    <div className={styles.media}>
      <div className={styles.player} role="img" aria-label={video.title}>
        <span className={styles.playerPlay} aria-hidden="true">
          <svg width="30" height="30" viewBox="0 0 24 24" fill="#ffffff">
            <path d="M6 4l14 8-14 8z" />
          </svg>
        </span>
        <div className={styles.playerBar} aria-hidden="true">
          <span className={styles.playerProgress} />
          <div className={styles.playerControls}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
              <path d="M6 4l14 8-14 8z" />
            </svg>
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M4 9v6h4l5 4V5L8 9z" />
              <path d="M16.5 8.5a5 5 0 0 1 0 7" />
            </svg>
            <span>{time}</span>
            <span className={styles.playerSpacer} />
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
            </svg>
          </div>
        </div>
      </div>
    </div>
  );
}
