"use client";

import { useState } from "react";
import { ThumbsDown, ThumbsUp } from "lucide-react";
import { kitConfig } from "@/kit.config";
import styles from "./sales-page.module.css";

export default function VideoMeta({ showExamples = false }: { showExamples?: boolean }) {
  const [reaction, setReaction] = useState<0 | 1 | -1>(0);
  const name = kitConfig.siteName;

  return (
    <>
      <div className={styles.channel}>
        <div className={`${styles.avatar} ${styles.templateAvatar} ${styles.ui}`} aria-hidden="true">
          {name.slice(0, 1).toUpperCase()}
        </div>
        <div className={`${styles.who} ${styles.ui}`}>
          <b>{name}</b>
          {showExamples ? (
            <div className={styles.views}>1.2K likes · 24K views · 3 weeks ago</div>
          ) : null}
        </div>
        <div className={`${styles.channelActs} ${styles.ui}`} aria-label="Video actions">
          <button
            type="button"
            className={`${styles.reactBtn} ${reaction === 1 ? styles.reactBtnOn : ""}`}
            aria-label="Like"
            onClick={() => setReaction((s) => (s === 1 ? 0 : 1))}
          >
            <ThumbsUp aria-hidden="true" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            className={`${styles.reactBtn} ${reaction === -1 ? styles.reactBtnOn : ""}`}
            aria-label="Dislike"
            onClick={() => setReaction((s) => (s === -1 ? 0 : -1))}
          >
            <ThumbsDown aria-hidden="true" strokeWidth={1.75} />
          </button>
        </div>
      </div>
    </>
  );
}
