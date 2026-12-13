"use client";

// The "Continue with Google" button — the primary CTA on both /login and
// /checkout, so it needs to visibly outrank the secondary "Continue with
// email instead" link below it.
//
// The "G" is Google's real, unmodified standard four-color mark (solid
// paths, no filters/gradients — nothing that can silently fail to
// render). Per explicit direction, there's deliberately no white chip
// behind it here (Google's own guidelines ask for one, but the icon
// reads fine directly on the dark fill and it's what was asked for) —
// so it's shown larger than a chip would otherwise allow, without ever
// stretching its aspect ratio.
//
// Fill/stroke/text color and size are intentionally *more* prominent than
// Google's literal button spec (#131314 fill / #8E918F stroke / #E3E3E3
// text) — bumped to pure white and bigger, so this button visibly wins
// over the email link beneath it. Font WEIGHT, though, stays exactly at
// Google's spec: Roboto Medium (500) — `font-medium` below, matching the
// only weight next/font loads for this button in app/layout.tsx. Anything
// heavier (font-semibold/600+) has no native 600 file to draw from, so the
// browser fakes it by synthetically thickening the 500 glyphs, which is
// what made the label look blurry.

function GoogleG({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 18 18" className={className} aria-hidden="true">
      <path
        fill="#4285F4"
        d="M17.64 9.2045c0-.6381-.0573-1.2518-.1636-1.8409H9v3.4814h4.8436c-.2086 1.125-.8427 2.0782-1.7955 2.7164v2.2581h2.9087c1.7018-1.5668 2.6836-3.8741 2.6836-6.615z"
      />
      <path
        fill="#34A853"
        d="M9 18c2.43 0 4.4673-.8059 5.9564-2.1805l-2.9087-2.2581c-.8064.5405-1.8368.8618-3.0477.8618-2.3436 0-4.3282-1.5831-5.0359-3.7104H.9573v2.3318C2.4382 15.9832 5.4818 18 9 18z"
      />
      <path
        fill="#FBBC05"
        d="M3.9641 10.71c-.18-.5405-.2823-1.1177-.2823-1.71s.1023-1.1695.2823-1.71V4.9582H.9573C.3477 6.1732 0 7.5477 0 9c0 1.4523.3477 2.8268.9573 4.0418L3.9641 10.71z"
      />
      <path
        fill="#EA4335"
        d="M9 3.5795c1.3214 0 2.5077.4541 3.4405 1.346l2.5813-2.5814C13.4632.8918 11.4259 0 9 0 5.4818 0 2.4382 2.0168.9573 4.9582L3.9641 7.29C4.6718 5.1627 6.6564 3.5795 9 3.5795z"
      />
    </svg>
  );
}

type GoogleSignInButtonProps = {
  onClick: () => void;
};

export default function GoogleSignInButton({
  onClick,
}: GoogleSignInButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{ fontFamily: "var(--font-roboto)" }}
      className="flex min-h-14 w-full cursor-pointer items-center justify-center gap-3 rounded-[10px] border border-[#8E918F] bg-[#131314] px-4 text-lg font-medium text-white transition-opacity hover:opacity-90 active:opacity-75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
    >
      <GoogleG className="h-6 w-6 flex-shrink-0" />
      <span>Continue with Google</span>
    </button>
  );
}
