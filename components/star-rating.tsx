// One star-rating look for the whole app: filled stars gold, unfilled
// outlined in border-strong by default. Interactive when `onChange` is
// passed (tap a star to set it, tap the same star again to clear);
// read-only display otherwise.
//
// GOLD-STARS item 1: filled stars used to be `accent` (the app's one
// orange, otherwise reserved for CTAs/value glyphs) — moved to a literal
// gold, `#FBBF24`, instead. Not a CSS custom property/theme token like
// `accent`/`warning`/etc. — a rating is a fixed "gold star" convention
// independent of this app's light/dark theming, not something that should
// re-point if a future theme changes `accent`. (It happens to be the same
// hex as the dark theme's `warning` token — coincidence, not a reuse; a
// star rating isn't a warning, and tying the two together would make an
// unrelated future change to one silently reskin the other.) See
// design.mdc's own note for why gold, like the flame/dot glyphs, is a
// display color, never a control color.
//
// `unfilledClassName` override (POUR-POLISH-2, item 1): `border-strong`'s
// dark-theme value measures only ~1.7:1 against `page`/`surface` —
// comfortably fine for the "decorative edge" role design.mdc documents for
// it, but an unfilled star's outline is information (which of the 5 slots
// exist), not decoration, and needs the 3:1 non-text minimum. The pour
// session's callers (unrated/read-only stars sitting directly on a
// photo-adjacent surface rather than a filled control) pass a literal
// `rgba(255,255,255,0.4)` instead — see the EMPTY-GLYPHS note below.
// Every other caller keeps the original `border-strong` look unchanged.
//
// EMPTY-GLYPHS: the pour-session callers used to pass the `muted` token
// (~6.9-7.2:1 on page/surface) here — semi-transparent in principle, but
// bright enough next to a filled gold star that it read as near-solid,
// same problem judge-flames.tsx's own unfilled default had. Replaced with
// the identical `rgba(255,255,255,0.4)` literal that file (and
// difficulty-dots.tsx's default) now use — ~3.83:1 on `page`, still clear
// of the 3:1 minimum, but visibly dimmer next to a filled glyph. All three
// glyph families (flames, dots, stars) share this one value now.
//
// PAGE-POLISH-3 item 6: an unfilled star used to render `fill="none"` —
// a bare 1.5px stroke outline, which reads as "nearly invisible" at these
// sizes (16-28px) regardless of how strong its color's contrast measures.
// Both states now render as a solid filled star, `currentColor` either
// way, differing only by which color each state passes — a filled dim
// star is unmistakably still a star slot, not a barely-there scratch.
// (PAGE-POLISH-5 briefly tried an accent-orange outline instead —
// GLYPH-REVERT undid that everywhere on the page; this is back to
// exactly this pre-PAGE-POLISH-5 look.)
// `size`/`gapClassName` (GLYPH-ROWS): a plain `"lg"` (20px) option and an
// override for the row's own gap, both defaulted to this component's
// original values (unchanged for every existing caller) so the ONE caller
// that needs a bigger glyph and tighter gap than the default — the
// history grid tile's star row, its largest, most legible element now
// that SCORE-BADGE retired the flame row it used to size-match — can do
// so without affecting the rating input or expanded-viewer read-only star
// row elsewhere on the page, both of which keep the original `md`/`gap-1`
// look.
export default function StarRating({
  value,
  onChange,
  size = "md",
  unfilledClassName = "text-border-strong",
  gapClassName = "gap-1",
}: {
  value: number;
  onChange?: (value: number) => void;
  size?: "sm" | "md" | "lg";
  unfilledClassName?: string;
  gapClassName?: string;
}) {
  const stars = [1, 2, 3, 4, 5];
  const dimension = size === "sm" ? "h-4 w-4" : size === "lg" ? "h-5 w-5" : "h-7 w-7";
  const readOnly = !onChange;

  return (
    <div
      className={`flex items-center ${gapClassName}`}
      role={readOnly ? undefined : "radiogroup"}
      aria-label="Rating"
    >
      {stars.map((star) => {
        const filled = star <= value;
        if (readOnly) {
          return <StarIcon key={star} filled={filled} className={dimension} unfilledClassName={unfilledClassName} />;
        }
        return (
          <button
            key={star}
            type="button"
            aria-pressed={filled}
            aria-label={`${star} star${star > 1 ? "s" : ""}`}
            onClick={() => onChange(star === value ? 0 : star)}
            className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center transition-transform hover:scale-110 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
          >
            <StarIcon filled={filled} className={dimension} unfilledClassName={unfilledClassName} />
          </button>
        );
      })}
    </div>
  );
}

function StarIcon({
  filled,
  className,
  unfilledClassName,
}: {
  filled: boolean;
  className: string;
  unfilledClassName: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`flex-shrink-0 ${className} ${filled ? "text-[#FBBF24]" : unfilledClassName}`}
      fill="currentColor"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 2.5l2.9 6.03 6.6.77-4.86 4.6 1.28 6.6L12 17.3l-5.92 3.2 1.28-6.6-4.86-4.6 6.6-.77z" />
    </svg>
  );
}
