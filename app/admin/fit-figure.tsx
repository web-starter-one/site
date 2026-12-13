import type { CSSProperties } from "react";

/**
 * KIT-015 (J42): a figure that sizes itself to the width of its card.
 *
 * The wrapper is a container; the figure's font size is the smaller of
 * `maxPx` and the size at which the text is exactly as wide as the
 * wrapper. The text width is estimated from the characters (Inter, bold,
 * tabular numbers): digits and most signs are about 0.66em wide, commas
 * and periods about 0.3em, a percent sign about 1.05em.
 */
export function figureWidthEm(text: string): number {
  let em = 0;
  for (const ch of text) {
    if (ch === "," || ch === "." || ch === " " || ch === ":") em += 0.3;
    else if (ch === "%") em += 1.05;
    else if (ch === "—") em += 1.0;
    else em += 0.66;
  }
  return Math.max(em, 1);
}

/** The widest of several figures, to give a group of cards one size. */
export function widestFigure(texts: (string | null)[]): string {
  let widest = "";
  for (const t of texts) {
    if (t && figureWidthEm(t) > figureWidthEm(widest || "0")) widest = t;
  }
  return widest || "0";
}

export default function FitFigure({
  text,
  maxPx,
  className = "",
  sizeAs,
}: {
  text: string;
  maxPx: number;
  className?: string;
  /** Size this figure as if it were this text (the widest of its group). */
  sizeAs?: string;
}) {
  const sizing = sizeAs && figureWidthEm(sizeAs) > figureWidthEm(text) ? sizeAs : text;
  const style = {
    "--fit-em": figureWidthEm(sizing).toFixed(2),
    "--fit-max": `${maxPx}px`,
  } as CSSProperties;
  return (
    <span className="@container block w-full min-w-0">
      <span className={`fit-figure block whitespace-nowrap ${className}`} style={style}>
        {text}
      </span>
    </span>
  );
}
