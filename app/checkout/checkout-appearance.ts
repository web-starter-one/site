import type { Appearance, CssFontSource } from "@stripe/stripe-js";

// Stripe's Payment Element and Express Checkout Element render inside
// their own iframes — a separate document that can't see this app's
// stylesheet or the self-hosted Inter font next/font injects into it.
// Loading the same typeface from Google's CDN directly is the
// documented way to get a real visual match inside that iframe (see
// https://stripe.com/docs/stripe-js/appearance-api#fonts).
export const CHECKOUT_FONTS: CssFontSource[] = [
  {
    cssSrc:
      "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap",
  },
];

// Maps this app's design tokens (app/globals.css) onto Stripe's
// Appearance API, so the Payment Element reads as part of this page
// rather than a dropped-in widget. Colors are the literal hex values
// from globals.css, not CSS variables — the iframe doesn't have access
// to this page's :root custom properties either.
export const CHECKOUT_APPEARANCE: Appearance = {
  theme: "stripe",
  variables: {
    fontFamily: "Inter, system-ui, sans-serif",
    fontSizeBase: "16px",
    colorPrimary: "#2563EB", // --accent
    colorBackground: "#FFFFFF",
    colorText: "#111827", // --ink
    colorTextSecondary: "#4B5563", // --muted
    colorTextPlaceholder: "#4B5563", // --muted
    colorDanger: "#B91C1C", // --error
    borderRadius: "10px",
    spacingUnit: "4px",
  },
  rules: {
    ".Input": {
      borderColor: "#98A1B0", // --border-strong
      boxShadow: "none",
    },
    ".Input:focus": {
      borderColor: "#2563EB", // --accent
      boxShadow: "0 0 0 2px rgba(37, 99, 235, 0.35)",
    },
    ".Label": {
      color: "#111827", // --ink
      fontWeight: "500",
    },
    ".Tab": {
      borderColor: "#C3C9D4", // --border
    },
    ".Tab:hover": {
      borderColor: "#98A1B0", // --border-strong
    },
    ".Tab--selected": {
      borderColor: "#2563EB", // --accent
      boxShadow: "0 0 0 1px #2563EB",
    },
  },
};
