"use client";

import { useEffect, useRef, useState } from "react";

interface OfferFlowsHeaderValueProps {
  value: string;
  maxFontSize?: number;
  minFontSize?: number;
  className?: string;
}

/**
 * Fits card header revenue and per-buyer numbers within their fixed columns.
 * Default size is 24px, weight 800, tabular-nums.
 * If a value is wider than its column (leaving 8px breathing room from dividers on each side),
 * it scales down smoothly until it fits, down to a floor of 16px.
 */
export function OfferFlowsHeaderValue({
  value,
  maxFontSize = 24,
  minFontSize = 16,
  className = "",
}: OfferFlowsHeaderValueProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLParagraphElement>(null);

  // Deterministic initial estimate based on character count so SSR matches closely
  const [fontSize, setFontSize] = useState<number>(() => {
    // Approx 14.5px per character at 24px in Inter tabular-nums weight 800.
    // Standard available inner width with 16px breathing room (8px left + 8px right)
    // in 125px column is ~109px; in 145px column is ~129px.
    const approxWidthAt24 = value.length * 14.5;
    if (approxWidthAt24 <= 109) return maxFontSize;
    const ratio = 109 / approxWidthAt24;
    return Math.max(minFontSize, Math.min(maxFontSize, Math.floor(maxFontSize * ratio * 10) / 10));
  });

  useEffect(() => {
    function measureAndFit() {
      const container = containerRef.current;
      const text = textRef.current;
      if (!container || !text) return;

      // Available width inside container minus 16px (8px breathing room each side)
      const availWidth = Math.max(0, container.clientWidth - 16);
      if (availWidth <= 0) return;

      // Measure unscaled width at maxFontSize
      text.style.fontSize = `${maxFontSize}px`;
      let textWidth = text.getBoundingClientRect().width;

      if (textWidth <= availWidth) {
        setFontSize(maxFontSize);
        text.style.fontSize = `${maxFontSize}px`;
        return;
      }

      // Calculate ratio and target font size
      const ratio = availWidth / textWidth;
      let nextSize = Math.max(
        minFontSize,
        Math.min(maxFontSize, Math.floor(maxFontSize * ratio * 10) / 10)
      );

      text.style.fontSize = `${nextSize}px`;
      textWidth = text.getBoundingClientRect().width;

      // Step down incrementally if kerning/subpixel rounding still exceeds availWidth
      while (nextSize > minFontSize && textWidth > availWidth) {
        nextSize = Math.max(minFontSize, Number((nextSize - 0.2).toFixed(1)));
        text.style.fontSize = `${nextSize}px`;
        textWidth = text.getBoundingClientRect().width;
      }

      setFontSize(nextSize);
    }

    measureAndFit();

    if (document.fonts?.ready) {
      document.fonts.ready.then(measureAndFit);
    }

    const observer = new ResizeObserver(measureAndFit);
    if (containerRef.current) {
      observer.observe(containerRef.current);
    }

    window.addEventListener("resize", measureAndFit);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measureAndFit);
    };
  }, [value, maxFontSize, minFontSize]);

  return (
    <div
      ref={containerRef}
      className="flex w-full min-w-0 items-baseline justify-center px-2"
    >
      <p
        ref={textRef}
        style={{ fontSize: `${fontSize}px` }}
        className={`font-extrabold leading-tight tabular-nums text-money-in whitespace-nowrap ${className}`}
      >
        {value}
      </p>
    </div>
  );
}
