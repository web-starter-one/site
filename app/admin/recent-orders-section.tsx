"use client";

import { useState } from "react";
import type { RecentOrder } from "@/lib/admin/metrics";
import InfoTooltip from "./info-tooltip";

function formatMoney(minorUnits: number, currency: string) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: (currency || "usd").toUpperCase(),
  }).format(minorUnits / 100);
}

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function formatCount(value: number) {
  return value.toLocaleString("en-US");
}

// DASH-UPGRADE-1C item 5: this section shrinks to a single header row
// (title, order count, total revenue) and only expands into the full
// order-by-order list on click — collapsed by default, since this is the
// least "at a glance" section on the page and the one most likely to run
// long. Its own client component (unlike every other section in
// dashboard-sections.tsx) purely because it needs the open/closed state;
// the data itself is still fetched server-side and passed in as props.
export default function RecentOrdersSection({
  orders,
  periodText,
}: {
  orders: RecentOrder[];
  periodText: string;
}) {
  const [open, setOpen] = useState(false);
  const totalMinorUnits = orders.reduce((sum, order) => sum + order.totalMinorUnits, 0);
  const currency = orders[0]?.currency ?? "usd";

  return (
    <section className="flex flex-col gap-3">
      {/* DASH-UPGRADE-2B item 6: was a <button> wrapping InfoTooltip's own
          <button> — invalid HTML ("<button> cannot be a descendant of
          <button>"), one of the dev overlay's 2 flagged issues. A
          `role="button"` div with its own keyboard handling gets the same
          click/Enter/Space/focus-ring behavior without nesting interactive
          elements; the inner ⓘ still needs its click to stopPropagation so
          opening the tooltip doesn't ALSO toggle this row (couldn't rely on
          nested-button semantics to isolate that click, either). */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            setOpen((value) => !value);
          }
        }}
        aria-expanded={open}
        className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-border bg-surface p-3.5 text-left transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:p-4"
      >
        <div className="flex items-center gap-1.5">
          <h2 className="text-[20px] text-ink">Recent orders</h2>
          <span onClick={(event) => event.stopPropagation()}>
            <InfoTooltip text="Grouped by checkout session, so a post-purchase upsell or a Monthly Plan trial shows under the same order they belong to, not as a separate entry." />
          </span>
        </div>
        <div className="flex items-center gap-3 text-sm text-muted">
          <span className="tabular-nums">
            {formatCount(orders.length)} order{orders.length === 1 ? "" : "s"} ·{" "}
            <span className="font-semibold text-ink">{formatMoney(totalMinorUnits, currency)}</span>
          </span>
          <span aria-hidden="true" className={`transition-transform ${open ? "rotate-180" : ""}`}>
            ▾
          </span>
        </div>
      </div>

      {open && (
        <>
          <p className="text-sm text-muted">Newest first, capped at 20, showing {periodText}.</p>
          {orders.length === 0 ? (
            <div className="rounded-xl border border-border bg-surface p-3.5 sm:p-4">
              <p className="text-center text-base text-muted">No data in this period yet.</p>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {orders.map((order) => (
                <div key={order.orderKey} className="rounded-xl border border-border bg-surface p-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm text-ink">{formatDateTime(order.createdAt)}</p>
                      <p className="truncate text-xs text-muted">{order.customerEmail}</p>
                    </div>
                    <p className="tabular-nums flex-shrink-0 text-sm font-semibold text-ink">
                      {formatMoney(order.totalMinorUnits, order.currency)}
                    </p>
                  </div>

                  <div className="mt-1.5 flex flex-col gap-0.5">
                    {order.lineItems.map((item, index) => (
                      <div key={index} className="flex items-baseline justify-between gap-3 text-sm">
                        <span className="truncate text-muted">{item.name}</span>
                        <span className={`tabular-nums flex-shrink-0 ${item.isTrial ? "text-muted" : "text-ink"}`}>
                          {item.isTrial ? "trial — $0" : formatMoney(item.amountMinorUnits, item.currency)}
                        </span>
                      </div>
                    ))}
                  </div>

                  <p className="mt-1.5 text-xs text-muted">
                    {order.utmSource ? `Source: ${order.utmSource}` : "Direct / untagged"}
                    {order.utmCampaign ? ` · ${order.utmCampaign}` : ""}
                  </p>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
