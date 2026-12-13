import Link from "next/link";
import { kitConfig } from "@/kit.config";
import { sellingHref } from "@/lib/kit/selling-href";

// Compact public-funnel footer (light theme tokens). Sales page keeps its
// own dark scoped footer and only shares these link targets.
const LINKS = [
  { href: "/terms", label: "Terms" },
  { href: "/privacy", label: "Privacy" },
  { href: "/refund-policy", label: "Refund Policy" },
  {
    href: `mailto:${kitConfig.supportEmail}`,
    label: "Contact",
    external: true,
  },
] as const;

export default function SiteFooter({
  className,
  bordered = true,
  quiet = false,
}: {
  /** Optional surface fill — defaults to `bg-page`. Checkout passes `bg-white`. */
  className?: string;
  /** Checkout omits the top rule so the footer sits on the same sheet. */
  bordered?: boolean;
  /** Checkout: `muted` links that stay muted on hover (no jump to `ink`). */
  quiet?: boolean;
}) {
  const linkClass = quiet
    ? "cursor-pointer text-muted underline-offset-2 transition-opacity hover:underline active:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
    : "cursor-pointer text-muted underline-offset-2 transition-colors hover:text-ink hover:underline active:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

  return (
    <footer
      className={`mt-auto px-4 py-8 text-center text-sm text-muted ${
        bordered ? "border-t border-border" : ""
      } ${className ?? "bg-page"}`}
    >
      <nav aria-label="Legal" className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
        {LINKS.map((link) =>
          "external" in link && link.external ? (
            <a key={link.href} href={link.href} className={linkClass}>
              {link.label}
            </a>
          ) : (
            <Link key={link.href} href={sellingHref(link.href)} className={linkClass}>
              {link.label}
            </Link>
          )
        )}
      </nav>
      <p className="mt-3 text-muted">
        &copy; {new Date().getFullYear()} {kitConfig.siteName}
      </p>
    </footer>
  );
}
