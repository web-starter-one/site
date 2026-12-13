import Image from "next/image";

// Same neutral placeholder glyph as app/checkout/checkout-auth-card.tsx,
// duplicated rather than imported so this file has no reason to ever
// touch that already-approved checkout screen.
function ImagePlaceholderIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-6 w-6 text-border-strong"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <circle cx="9" cy="10" r="1.5" />
      <path d="M4.5 16.5l4.5-4.5 3 3 3.5-4 4 4.5" />
    </svg>
  );
}

type ProductImageProps = {
  src: string | null;
  alt: string;
  // Fixed pixel size (inline style, wins over any width/height utility
  // class) OR responsive Tailwind size classes (e.g. "h-20 w-20 sm:h-24
  // sm:w-24") via className — pass one or the other, not both, since an
  // inline style always beats a class for the same CSS property and would
  // silently cancel out responsive width/height classes.
  size?: number;
  sizes?: string;
  className?: string;
  fit?: "cover" | "contain";
};

export default function ProductImage({
  src,
  alt,
  size,
  sizes,
  className = "",
  fit = "cover",
}: ProductImageProps) {
  return (
    <div
      className={`relative flex-shrink-0 overflow-hidden rounded bg-page ${className}`}
      style={size !== undefined ? { width: size, height: size } : undefined}
    >
      {src ? (
        <Image
          src={src}
          alt={alt}
          fill
          sizes={sizes ?? (size !== undefined ? `${size}px` : undefined)}
          className={fit === "contain" ? "object-contain" : "object-cover"}
          unoptimized={src.endsWith(".svg")}
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center">
          <ImagePlaceholderIcon />
        </div>
      )}
    </div>
  );
}
