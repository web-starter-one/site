// Small inline icon set for this page's comment sheet — kept local to
// this route. Channel-row thumbs use lucide-react ThumbsUp / ThumbsDown.

export function ThumbUpSmallIcon({ className }: { className?: string }) {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M7 22V11l5-8 1.5 1.5c.5.5.7 1.3.5 2L13 11h6a2 2 0 0 1 2 2.4l-1.4 6A2 2 0 0 1 17.6 21H9" />
      <path d="M7 11H3v11h4" />
    </svg>
  );
}

export function ThumbDownSmallIcon({ className }: { className?: string }) {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinejoin="round"
      style={{ transform: "rotate(180deg)" }}
      className={className}
      aria-hidden="true"
    >
      <path d="M7 22V11l5-8 1.5 1.5c.5.5.7 1.3.5 2L13 11h6a2 2 0 0 1 2 2.4l-1.4 6A2 2 0 0 1 17.6 21H9" />
      <path d="M7 11H3v11h4" />
    </svg>
  );
}

export function CloseIcon({ size = 20 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}
