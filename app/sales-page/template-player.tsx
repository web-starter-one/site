import styles from "./sales-page.module.css";

/**
 * KIT-019 (J46): the video's place on a template, drawn to look like a
 * player. KIT-024: its own file, so the sales page and the offers after
 * the purchase show the same one. A site owner replaces it with their
 * video. `time` is what the player's clock shows.
 */
export default function TemplatePlayer({ time = "2:14 / 12:30" }: { time?: string }) {
  return (
    <div
      className={`${styles.templateVideo} ${styles.ui}`}
      role="img"
      aria-label="Video"
    >
      <div className={styles.tvCenter}>
        <span className={styles.tvPlay} aria-hidden="true">
          <svg width="30" height="30" viewBox="0 0 24 24" fill="#ffffff">
            <path d="M6 4l14 8-14 8z" />
          </svg>
        </span>
      </div>
      <div className={styles.tvBar} aria-hidden="true">
        <span className={styles.tvProgress}>
          <span />
        </span>
        <div className={styles.tvControls}>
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
          <span className={styles.tvSpacer} />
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
  );
}
