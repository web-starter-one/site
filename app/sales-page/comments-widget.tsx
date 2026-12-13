"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import styles from "./sales-page.module.css";
import { EXAMPLE_COMMENTS, SEED_COMMENTS, type SeedComment } from "./comments-data";
import { ThumbDownSmallIcon, ThumbUpSmallIcon, CloseIcon } from "./icons";
import { track } from "@/lib/tracking/track";

const COMMENTS_SCROLL_PX = 40;
const COMMENT_POSTED_BODY_MAX = 4000;

type PostedComment = {
  id: string;
  body: string;
};

type SortMode = "top" | "newest";

function initialOf(name: string) {
  return name.charAt(0).toUpperCase();
}

function GuestCommentAvatar() {
  // Circle fill uses --comments-avatar so it stays distinct from the box.
  return (
    <div className={`${styles.cAvatar} ${styles.cAvatarGuest}`} aria-hidden="true">
      <svg viewBox="0 0 34 34">
        <rect width="34" height="34" fill="currentColor" />
        <circle cx="17" cy="12.5" r="5" fill="#d4c7b0" />
        <path d="M8.5 29.5c1-5.5 3.8-8.5 8.5-8.5s7.5 3 8.5 8.5" fill="#d4c7b0" />
      </svg>
    </div>
  );
}

function CommentAvatar({ comment }: { comment: SeedComment }) {
  const { avatarKind, avatarColor, gradientFrom, gradientTo, name, id } = comment;

  if (avatarKind === "swirl") {
    return (
      <div className={styles.cAvatar} aria-hidden="true">
        <svg viewBox="0 0 34 34">
          <rect width="34" height="34" fill="#3a2415" />
          <circle cx="17" cy="18" r="11" fill="#8a5a33" />
          <path
            d="M17 11c4 0 6.5 3 6.5 5.5 0 3.5-3.5 5-6.5 5s-6.5-1.5-6.5-5C10.5 14 13 11 17 11z"
            fill="#efe6d8"
          />
          <path
            d="M17 14c1.8 0 3 1.2 3 2.4 0 1.6-1.6 2.6-3 2.6s-3-1-3-2.6c0-1.2 1.2-2.4 3-2.4z"
            fill="#8a5a33"
          />
        </svg>
      </div>
    );
  }

  if (avatarKind === "gradient-initial") {
    const gradId = `grad-${id}`;
    return (
      <div className={styles.cAvatar} aria-hidden="true">
        <svg viewBox="0 0 34 34">
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor={gradientFrom} />
              <stop offset="1" stopColor={gradientTo} />
            </linearGradient>
          </defs>
          <rect width="34" height="34" fill={`url(#${gradId})`} />
          <text
            x="17"
            y="22"
            textAnchor="middle"
            fontFamily="Sora,sans-serif"
            fontSize="14"
            fontWeight="700"
            fill="#fff"
          >
            {initialOf(name)}
          </text>
        </svg>
      </div>
    );
  }

  if (avatarKind === "sunrise") {
    const gradId = `sun-${id}`;
    return (
      <div className={styles.cAvatar} aria-hidden="true">
        <svg viewBox="0 0 34 34">
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={gradientFrom} />
              <stop offset="1" stopColor={gradientTo} />
            </linearGradient>
          </defs>
          <rect width="34" height="34" fill={`url(#${gradId})`} />
          <circle cx="17" cy="20" r="7" fill="#ffd9a0" />
          <rect y="24" width="34" height="10" fill="#7a3a10" />
        </svg>
      </div>
    );
  }

  if (avatarKind === "mug") {
    return (
      <div className={styles.cAvatar} aria-hidden="true">
        <svg viewBox="0 0 34 34">
          <rect width="34" height="34" fill="#1d1712" />
          <ellipse cx="16" cy="20" rx="9" ry="4" fill="#8a5a33" />
          <path d="M7 20h18l-2 8H9z" fill="#efe6d8" />
          <path
            d="M25 21c3 0 4 1.5 3.5 3-.4 1.4-2 2-4 1.6"
            fill="none"
            stroke="#efe6d8"
            strokeWidth={2}
          />
        </svg>
      </div>
    );
  }

  if (avatarKind === "person") {
    return (
      <div className={styles.cAvatar} aria-hidden="true">
        <svg viewBox="0 0 34 34">
          <rect width="34" height="34" fill="#2b4a6a" />
          <circle cx="17" cy="13" r="6.5" fill="#d9a36f" />
          <path d="M6 31c1.5-7 6-10 11-10s9.5 3 11 10" fill="#d9a36f" />
          <path
            d="M10.5 12c0-5 3-8 6.5-8s6.5 3 6.5 8l-2.5-1.6-2 1.4-2-1.6-2 1.6-2-1.6z"
            fill="#3a281a"
          />
        </svg>
      </div>
    );
  }

  if (avatarKind === "plant") {
    return (
      <div className={styles.cAvatar} aria-hidden="true">
        <svg viewBox="0 0 34 34">
          <rect width="34" height="34" fill="#233a2b" />
          <path
            d="M17 28V14M17 20c-4-1-7-4-7-9 5 0 8 3 7 9zM17 17c4-1 7-4 7-9-5 0-8 3-7 9z"
            stroke="#7ac48f"
            strokeWidth={2.5}
            fill="none"
            strokeLinecap="round"
          />
        </svg>
      </div>
    );
  }

  return (
    <div className={styles.cAvatar} style={{ background: avatarColor }} aria-hidden="true">
      {initialOf(name)}
    </div>
  );
}

export default function CommentsWidget({ examples = false }: { examples?: boolean }) {
  // KIT-019 (J46), KIT-033 (J63): the site's own comments, or the examples
  // while it has none of its own.
  const showingExamples = SEED_COMMENTS.length === 0 && examples;
  const seed = showingExamples ? EXAMPLE_COMMENTS : SEED_COMMENTS;
  const [open, setOpen] = useState(false);
  const [sortMode, setSortMode] = useState<SortMode>("top");
  const [posted, setPosted] = useState<PostedComment[]>([]);
  const [reactions, setReactions] = useState<Record<string, 1 | -1 | 0>>({});
  const [draft, setDraft] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const openedAt = useRef<number | null>(null);
  const openedOnce = useRef(false);
  const scrolledOnce = useRef(false);
  const focusedOnce = useRef(false);
  const postedOnce = useRef(false);
  const closedOnce = useRef(false);

  const openSheet = () => {
    setOpen(true);
    if (openedOnce.current) return;
    openedOnce.current = true;
    openedAt.current = Date.now();
    track("comments_opened");
  };

  const closeSheet = () => {
    setOpen(false);
    if (closedOnce.current || openedAt.current === null) return;
    closedOnce.current = true;
    const openSeconds = Math.max(
      0,
      Math.round((Date.now() - openedAt.current) / 1000)
    );
    openedAt.current = null;
    track("comments_closed", { open_seconds: openSeconds });
  };

  const total = seed.length + posted.length;

  // Same body-scroll lock pattern used elsewhere in the app for a fixed
  // overlay (see pour-session.tsx) instead of the mockup's `body.sheet-open`
  // global CSS class, which this page's own CSS module can't reach.
  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  // "Top" keeps the curated seed order (matches the mockup's own
  // `originalOrder` snapshot); "Newest" re-sorts by days-ago ascending.
  // A freshly posted comment always sits above both, exactly like the
  // mockup's own prepend-to-list behavior.
  const orderedSeed = useMemo(() => {
    if (sortMode === "top") return seed;
    return [...seed].sort((a, b) => a.daysAgo - b.daysAgo);
  }, [sortMode, seed]);

  const likeCountFor = (comment: SeedComment) => {
    const state = reactions[comment.id] ?? 0;
    return comment.likes + (state === 1 ? 1 : 0);
  };

  const toggleReaction = (id: string, direction: 1 | -1) => {
    track("comment_reaction", {
      reaction: direction === 1 ? "like" : "dislike",
    });
    setReactions((prev) => {
      const current = prev[id] ?? 0;
      return { ...prev, [id]: current === direction ? 0 : direction };
    });
  };

  const handlePost = () => {
    const text = draft.trim();
    if (!text) return;
    if (!postedOnce.current) {
      postedOnce.current = true;
      track("comment_posted", {
        body: draft.slice(0, COMMENT_POSTED_BODY_MAX),
      });
    }
    setPosted((prev) => [{ id: `you-${prev.length}-${Date.now()}`, body: text }, ...prev]);
    setDraft("");
  };

  useEffect(() => {
    if (!open) return;
    const el = listRef.current;
    if (!el) return;
    const onScroll = () => {
      if (scrolledOnce.current) return;
      if (el.scrollTop < COMMENTS_SCROLL_PX) return;
      scrolledOnce.current = true;
      track("comments_scrolled");
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [open]);

  return (
    <>
      <section
        className={styles.commentsPreview}
        role="button"
        tabIndex={0}
        aria-label="Open comments"
        onClick={openSheet}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            openSheet();
          }
        }}
      >
        <div className={`${styles.cpHead} ${styles.ui}`}>
          Comments <span>{total}</span>
        </div>
        <div className={styles.cpRow}>
          <GuestCommentAvatar />
          <div className={`${styles.cpFakeInput} ${styles.ui}`}>Comment...</div>
        </div>
      </section>

      <div className={`${styles.cSheet} ${open ? styles.cSheetOpen : ""}`} aria-hidden={!open}>
        <div className={styles.cBackdrop} onClick={closeSheet} />
        <div className={styles.cPanel} role="dialog" aria-label="Comments">
          <div className={styles.cGrab} />
          <div className={styles.cHead}>
            <b className={styles.ui}>Comments</b>
            <span className={styles.ui}>{total}</span>
            <button aria-label="Close comments" onClick={closeSheet}>
              <CloseIcon />
            </button>
          </div>
          <div className={`${styles.cChips} ${styles.ui}`}>
            <button
              type="button"
              className={`${styles.chip} ${sortMode === "top" ? styles.chipActive : ""}`}
              onClick={() => {
                setSortMode("top");
                track("comments_sorted", { sort: "top" });
              }}
            >
              Top
            </button>
            <button
              type="button"
              className={`${styles.chip} ${sortMode === "newest" ? styles.chipActive : ""}`}
              onClick={() => {
                setSortMode("newest");
                track("comments_sorted", { sort: "newest" });
              }}
            >
              Newest
            </button>
          </div>
          <div className={styles.cList} ref={listRef}>
            {posted.map((p) => (
              <div key={p.id} className={styles.cItem}>
                <div className={styles.cAvatar} style={{ background: "#7a5cc4" }} aria-hidden="true">
                  Y
                </div>
                <div className={styles.cMain}>
                  <div className={`${styles.cMeta} ${styles.ui}`}>You &middot; just now</div>
                  <p>{p.body}</p>
                  <div className={`${styles.cActs} ${styles.ui}`}>
                    <button
                      type="button"
                      className={styles.cbtn}
                      aria-label="Like"
                      onClick={() =>
                        track("comment_reaction", { reaction: "like" })
                      }
                    >
                      <ThumbUpSmallIcon />
                    </button>
                    <span>0</span>
                    <span className={styles.gap} />
                    <button
                      type="button"
                      className={styles.cbtn}
                      aria-label="Dislike"
                      onClick={() =>
                        track("comment_reaction", { reaction: "dislike" })
                      }
                    >
                      <ThumbDownSmallIcon />
                    </button>
                  </div>
                </div>
              </div>
            ))}
            {orderedSeed.map((comment) => {
              const state = reactions[comment.id] ?? 0;
              return (
                <div key={comment.id} className={styles.cItem}>
                  <CommentAvatar comment={comment} />
                  <div className={styles.cMain}>
                    <div className={`${styles.cMeta} ${styles.ui}`}>
                      {comment.name} &middot; {comment.timeLabel}
                    </div>
                    <p>{comment.body}</p>
                    <div className={`${styles.cActs} ${styles.ui}`}>
                      <button
                        type="button"
                        className={`${styles.cbtn} ${state === 1 ? styles.cbtnOn : ""}`}
                        aria-label="Like"
                        onClick={() => toggleReaction(comment.id, 1)}
                      >
                        <ThumbUpSmallIcon />
                      </button>
                      <span>{likeCountFor(comment)}</span>
                      <span className={styles.gap} />
                      <button
                        type="button"
                        className={`${styles.cbtn} ${state === -1 ? styles.cbtnOn : ""}`}
                        aria-label="Dislike"
                        onClick={() => toggleReaction(comment.id, -1)}
                      >
                        <ThumbDownSmallIcon />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <div className={styles.cComposer}>
            <GuestCommentAvatar />
            <input
              className={styles.ui}
              type="text"
              placeholder="Comment..."
              maxLength={400}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onFocus={() => {
                if (focusedOnce.current) return;
                focusedOnce.current = true;
                track("comment_input_focused");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") handlePost();
              }}
            />
            <button type="button" className={styles.ui} onClick={handlePost}>
              Post
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
