"use client";

import { useState } from "react";

// Permanent internal reference page for the design system in
// .cursor/rules/design.mdc. Not linked from any navigation.
// Color values shown below are read live from the CSS variables
// defined in app/globals.css, never duplicated as literals here.

const BRAND_COLORS = [
  { label: "Page background", cssVar: "--page", swatch: "bg-page" },
  { label: "Surface", cssVar: "--surface", swatch: "bg-surface" },
  { label: "Ink (primary text)", cssVar: "--ink", swatch: "bg-ink" },
  { label: "Muted (secondary text)", cssVar: "--muted", swatch: "bg-muted" },
  { label: "Accent", cssVar: "--accent", swatch: "bg-accent" },
  {
    label: "Accent ink (button label)",
    cssVar: "--accent-ink",
    swatch: "bg-accent-ink",
  },
  { label: "Border (subtle)", cssVar: "--border", swatch: "bg-border" },
  {
    label: "Border (strong)",
    cssVar: "--border-strong",
    swatch: "bg-border-strong",
  },
  { label: "Link", cssVar: "--link", swatch: "bg-link" },
  {
    label: "Accent hover",
    cssVar: "--accent-hover",
    swatch: "bg-accent-hover",
  },
] as const;

const STATUS_COLORS = [
  { label: "Success", cssVar: "--success", swatch: "bg-success" },
  { label: "Warning", cssVar: "--warning", swatch: "bg-warning" },
  { label: "Error", cssVar: "--error", swatch: "bg-error" },
] as const;

const ALL_COLOR_VARS = [...BRAND_COLORS, ...STATUS_COLORS].map(
  (token) => token.cssVar
);

function readLiveTokenValues(varNames: string[]) {
  if (typeof document === "undefined") return {};
  const computed = getComputedStyle(document.documentElement);
  const next: Record<string, string> = {};
  for (const name of varNames) {
    next[name] = computed.getPropertyValue(name).trim() || "unset";
  }
  return next;
}

function useLiveTokenValues(varNames: string[]) {
  const [values] = useState<Record<string, string>>(() =>
    readLiveTokenValues(varNames)
  );
  return values;
}

function Label({ children }: { children: React.ReactNode }) {
  return (
    <p className="mb-2 text-xs uppercase tracking-wide text-muted">
      {children}
    </p>
  );
}

function ColorSwatch({
  label,
  swatch,
  value,
}: {
  label: string;
  swatch: string;
  value: string;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className={`h-16 w-full rounded-lg border border-border ${swatch}`} />
      <div className="text-sm text-ink">{label}</div>
      {/* Read live client-side from getComputedStyle; intentionally differs
          from the server-rendered placeholder, so we tell React to trust it. */}
      <div
        className="font-mono text-xs text-muted"
        suppressHydrationWarning
      >
        {value}
      </div>
    </div>
  );
}

function Badge({
  label,
  colorClass,
}: {
  label: string;
  colorClass: string;
}) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-3 py-1 text-xs ${colorClass}`}
    >
      {label}
    </span>
  );
}

function Toast({
  label,
  accentClass,
}: {
  label: string;
  accentClass: string;
}) {
  return (
    <div
      className={`flex items-center gap-3 rounded-xl border-l-4 bg-surface p-4 ${accentClass}`}
    >
      <p className="text-sm text-ink">{label}</p>
    </div>
  );
}

export default function DesignPreviewPage() {
  const values = useLiveTokenValues(ALL_COLOR_VARS);

  return (
    <div className="min-h-full px-4 py-10 sm:px-6 md:px-8">
      <div className="mx-auto flex max-w-3xl flex-col gap-14">
        <header>
          <h1 className="text-[32px]">Design Preview</h1>
          <p className="mt-2 text-base text-muted">
            Live reference for the tokens and components defined in
            .cursor/rules/design.mdc. This page is not linked from
            navigation.
          </p>
        </header>

        <section>
          <h2 className="mb-6 text-[24px]">Colors</h2>

          <Label>Brand</Label>
          <div className="mb-8 grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-5">
            {BRAND_COLORS.map((token) => (
              <ColorSwatch
                key={token.cssVar}
                label={token.label}
                swatch={token.swatch}
                value={values[token.cssVar] ?? "…"}
              />
            ))}
          </div>

          <Label>Status</Label>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            {STATUS_COLORS.map((token) => (
              <ColorSwatch
                key={token.cssVar}
                label={token.label}
                swatch={token.swatch}
                value={values[token.cssVar] ?? "…"}
              />
            ))}
          </div>
        </section>

        <section>
          <h2 className="mb-6 text-[24px]">Typography</h2>
          <div className="flex flex-col gap-6">
            <div>
              <Label>H1</Label>
              <p className="font-heading text-[32px] font-bold text-ink">
                The quick brown fox
              </p>
            </div>
            <div>
              <Label>H2</Label>
              <p className="font-heading text-[24px] font-bold text-ink">
                The quick brown fox
              </p>
            </div>
            <div>
              <Label>H3</Label>
              <p className="font-heading text-[20px] font-bold text-ink">
                The quick brown fox
              </p>
            </div>
            <div>
              <Label>Body text</Label>
              <p className="text-base text-ink">
                The quick brown fox jumps over the lazy dog.
              </p>
            </div>
            <div>
              <Label>Secondary text</Label>
              <p className="text-base text-muted">
                The quick brown fox jumps over the lazy dog.
              </p>
            </div>
            <div>
              <Label>Link inside running text</Label>
              <p className="text-base text-ink">
                Read the{" "}
                <a href="#" className="text-link underline">
                  full recipe
                </a>{" "}
                before you start the fire.
              </p>
            </div>
          </div>
        </section>

        <section>
          <h2 className="mb-6 text-[24px]">Buttons</h2>
          <div className="flex flex-col gap-6 sm:flex-row sm:flex-wrap">
            <div>
              <Label>Primary</Label>
              <button className="inline-flex min-h-12 items-center justify-center rounded-[10px] bg-accent px-5 py-3.5 font-semibold text-accent-ink transition-colors hover:bg-accent-hover">
                Continue
              </button>
            </div>
            <div>
              <Label>Primary — hover state</Label>
              <div className="inline-flex min-h-12 items-center justify-center rounded-[10px] bg-accent-hover px-5 py-3.5 font-semibold text-accent-ink">
                Continue
              </div>
            </div>
            <div>
              <Label>Secondary</Label>
              <button className="inline-flex min-h-12 items-center justify-center rounded-[10px] border border-ink px-5 py-3.5 font-semibold text-ink transition-colors hover:bg-surface">
                Cancel
              </button>
            </div>
            <div>
              <Label>Secondary — hover state</Label>
              <div className="inline-flex min-h-12 items-center justify-center rounded-[10px] border border-ink bg-surface px-5 py-3.5 font-semibold text-ink">
                Cancel
              </div>
            </div>
          </div>
        </section>

        <section>
          <h2 className="mb-6 text-[24px]">Form field</h2>
          <div className="flex flex-col gap-6 sm:flex-row sm:flex-wrap">
            <div className="flex w-full max-w-sm flex-col gap-2">
              <Label>Default</Label>
              <label htmlFor="preview-name" className="text-sm text-ink">
                Name
              </label>
              <input
                id="preview-name"
                placeholder="Grok"
                className="min-h-12 w-full rounded-[10px] border border-border-strong bg-page px-4 text-base text-ink placeholder-muted focus:outline-none focus:ring-2 focus:ring-accent"
              />
            </div>
            <div className="flex w-full max-w-sm flex-col gap-2">
              <Label>Focus state</Label>
              <label
                htmlFor="preview-name-focus"
                className="text-sm text-ink"
              >
                Name
              </label>
              <input
                id="preview-name-focus"
                placeholder="Grok"
                readOnly
                className="min-h-12 w-full rounded-[10px] border border-border-strong bg-page px-4 text-base text-ink placeholder-muted outline-none ring-2 ring-accent"
              />
            </div>
          </div>
        </section>

        <section>
          <h2 className="mb-6 text-[24px]">Card &amp; badges</h2>
          <div className="flex flex-col gap-6">
            <div className="max-w-sm">
              <Label>Card</Label>
              <div className="rounded-xl border border-border bg-surface p-4 md:p-5">
                <p className="font-heading text-[20px] font-bold text-ink">
                  Mammoth Stew
                </p>
                <p className="mt-1 text-sm text-muted">
                  A slow-cooked staple recipe for cold nights.
                </p>
              </div>
            </div>
            <div>
              <Label>Badges</Label>
              <div className="flex flex-wrap gap-3">
                <Badge
                  label="Neutral"
                  colorClass="border-border-strong text-muted"
                />
                <Badge
                  label="Success"
                  colorClass="border-success text-success"
                />
                <Badge
                  label="Warning"
                  colorClass="border-warning text-warning"
                />
                <Badge label="Error" colorClass="border-error text-error" />
              </div>
            </div>
          </div>
        </section>

        <section>
          <h2 className="mb-6 text-[24px]">Toast</h2>
          <div className="flex flex-col gap-3">
            <Toast label="Recipe saved successfully." accentClass="border-success" />
            <Toast label="Your session is about to expire." accentClass="border-warning" />
            <Toast label="Could not reach the server." accentClass="border-error" />
          </div>
        </section>

        <section>
          <h2 className="mb-6 text-[24px]">Table</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border-strong">
                  <th className="py-2 pr-4 font-heading font-bold text-ink">
                    Recipe
                  </th>
                  <th className="py-2 pr-4 font-heading font-bold text-ink">
                    Difficulty
                  </th>
                  <th className="py-2 font-heading font-bold text-ink">
                    Status
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-border-strong">
                  <td className="py-2 pr-4 text-ink">Mammoth Stew</td>
                  <td className="py-2 pr-4 text-muted">Beginner</td>
                  <td className="py-2 text-success">Ready</td>
                </tr>
                <tr className="border-b border-border-strong">
                  <td className="py-2 pr-4 text-ink">Fire-Roasted Roots</td>
                  <td className="py-2 pr-4 text-muted">Intermediate</td>
                  <td className="py-2 text-warning">In progress</td>
                </tr>
                <tr>
                  <td className="py-2 pr-4 text-ink">Cave Bread</td>
                  <td className="py-2 pr-4 text-muted">Advanced</td>
                  <td className="py-2 text-error">Failed</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
