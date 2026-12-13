import type { ReactNode } from "react";
import InfoTooltip from "@/app/admin/info-tooltip";
import { kitConfig } from "@/kit.config";
import { MEMBER_CATALOG } from "@/lib/products/member-catalog";
import type { ArmReport, SplitTestReport } from "@/lib/split-tests/report";
import {
  liftVsControl,
  moneyConfidence,
  rateConfidence,
  resolveCallStripState,
  type Confidence,
  type Lift,
} from "@/lib/split-tests/stats";
import { armColor } from "./arm-colors";
import ModePreservingLink from "./mode-preserving-link";
import RevenuePerPersonChart from "./revenue-per-person-chart";
import SplitTestStatusToggle from "./split-test-status-toggle";

/** Mockup negative chip/text — replaces prior error red on these pages only. */
const SPLIT_BAD = "#b91c1c";
const SPLIT_GOOD = "#15803d"; // the success color

const OFFER_SUBLABEL: Record<string, string> = {
  fire: "free trial bump offer",
  bump: "bump offer",
  upsell1: "upsell 1",
  upsell2: "upsell 2",
};

/** KIT-012: an offer carries its product key; show the product's name. */
function offerName(productKey: string): string {
  const catalog: Record<string, { title: string } | undefined> = MEMBER_CATALOG;
  return catalog[productKey]?.title ?? productKey;
}

function formatMoney0(minorUnits: number, currency: string) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: (currency || "usd").toUpperCase(),
    maximumFractionDigits: 0,
  }).format(minorUnits / 100);
}

function formatMoney2(minorUnits: number, currency: string) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: (currency || "usd").toUpperCase(),
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(minorUnits / 100);
}

function formatPercent1(value: number | null | undefined) {
  const n = value == null || !Number.isFinite(value) ? 0 : value;
  return `${Number(n.toFixed(1))}%`;
}

function formatCount(value: number) {
  return value.toLocaleString("en-US");
}

function formatCreatedAt(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return iso;
  return d.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function moneyOrZero(value: number | null | undefined): number {
  return value == null || !Number.isFinite(value) ? 0 : value;
}

function pctOrZero(value: number | null | undefined): number {
  return value == null || !Number.isFinite(value) ? 0 : value;
}

function StatusPill({ status }: { status: "enabled" | "disabled" }) {
  const running = status === "enabled";
  return (
    <span
      className={`inline-flex items-center rounded-full px-3 py-1 text-[13px] font-bold ${
        running
          ? "bg-success/14 text-success"
          : "bg-warning/14 text-warning"
      }`}
    >
      {running ? "Running" : "Disabled"}
    </span>
  );
}

function ArmDot({ index }: { index: number }) {
  return (
    <span
      className="inline-block h-2.5 w-2.5 flex-shrink-0 rounded-full"
      style={{ backgroundColor: armColor(index) }}
      aria-hidden="true"
    />
  );
}

/** Arm name with mockup-matching 8px gap after the color dot. */
function ArmLabel({
  index,
  children,
  className = "",
}: {
  index: number;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <ArmDot index={index} />
      <span>{children}</span>
    </span>
  );
}

function LiftChip({
  lift,
  size = "md",
}: {
  lift: Lift;
  size?: "md" | "lg";
}) {
  if (lift.kind === "no_data") {
    return (
      <span className="text-lg font-medium text-muted" aria-hidden="true">
        —
      </span>
    );
  }
  const rounded = Math.round(Math.abs(lift.changePercent));
  const symbol =
    lift.direction === "up" ? "▲" : lift.direction === "down" ? "▼" : "–";
  const up = lift.direction === "up";
  const down = lift.direction === "down";
  const pad = size === "lg" ? "px-2.5 py-0.5 text-[17px]" : "px-2 py-0.5 text-[15px]";
  return (
    <span
      className={`tabular-nums inline-block rounded-lg font-extrabold ${pad}`}
      style={
        up
          ? { color: SPLIT_GOOD, backgroundColor: "rgba(74,222,128,0.12)" }
          : down
            ? { color: SPLIT_BAD, backgroundColor: "rgba(248,113,113,0.12)" }
            : undefined
      }
    >
      <span aria-hidden="true">{symbol}</span> {rounded}%
    </span>
  );
}

function DiffText({ lift }: { lift: Lift }) {
  if (lift.kind === "no_data") {
    return <span className="text-lg font-medium text-muted">—</span>;
  }
  const rounded = Math.round(Math.abs(lift.changePercent));
  const symbol =
    lift.direction === "up" ? "▲" : lift.direction === "down" ? "▼" : "–";
  const color =
    lift.direction === "up"
      ? SPLIT_GOOD
      : lift.direction === "down"
        ? SPLIT_BAD
        : undefined;
  return (
    <span
      className="tabular-nums text-[21px] font-extrabold"
      style={color ? { color } : { color: "var(--muted)" }}
    >
      <span aria-hidden="true">{symbol}</span> {rounded}%
    </span>
  );
}

function ConfText({ conf }: { conf: Confidence }) {
  if (conf.kind === "none") {
    return <span className="text-lg font-medium text-muted">—</span>;
  }
  return (
    <span className="tabular-nums text-[21px] font-bold text-ink">
      {conf.percent}%
    </span>
  );
}

function ValBar({
  index,
  ratio,
}: {
  index: number;
  /** 0–1 relative to the larger of the two arm values. */
  ratio: number;
}) {
  const width = `${Math.max(0, Math.min(1, ratio)) * 100}%`;
  return (
    <div className="mt-2.5 h-[7px] max-w-[230px] rounded-full bg-ink/10">
      <i
        className="block h-full rounded-full"
        style={{ width, backgroundColor: armColor(index) }}
      />
    </div>
  );
}

function aboutThisTestText(report: SplitTestReport): string {
  const { test } = report;
  const parts = [
    test.description?.trim() ||
      "Once a test is enabled, its versions and split are frozen. To change a test, create a new one.",
    `Created ${formatCreatedAt(test.created_at)}.`,
  ];
  // Period is shown by the Period control — not restated here.
  return parts.join(" ");
}

// ----------------------------------------------------------------------------
// Call strip
// ----------------------------------------------------------------------------

function CallStrip({ report }: { report: SplitTestReport }) {
  const control = report.arms[0];
  const variant = report.arms[1];
  if (!control || !variant) return null;
  const currency = control.money.currency || "usd";

  const state = resolveCallStripState({
    srmWarn: report.srm.warn,
    controlShare: control.actualShare,
    variantShare: variant.actualShare,
    controlPeople: control.funnel.viewedCheckout,
    variantPeople: variant.funnel.viewedCheckout,
    controlBuyers: control.funnel.purchased,
    variantBuyers: variant.funnel.purchased,
    controlRpv: control.money.revenuePerVisitorMinorUnits,
    variantRpv: variant.money.revenuePerVisitorMinorUnits,
    controlSumR: control.money.revenueMinorUnits,
    controlSumR2: control.money.personRevenueSumSqMinorUnits,
    variantSumR: variant.money.revenueMinorUnits,
    variantSumR2: variant.money.personRevenueSumSqMinorUnits,
    controlLabel: control.armLabel,
    variantLabel: variant.armLabel,
  });

  const total =
    control.funnel.viewedCheckout + variant.funnel.viewedCheckout;
  const cShare =
    total > 0 ? (control.funnel.viewedCheckout / total) * 100 : 50;
  const vShare =
    total > 0 ? (variant.funnel.viewedCheckout / total) * 100 : 50;
  const splitHealthy = !report.srm.warn && total > 0;

  let borderClass = "border-l-[5px] border-l-muted";
  if (state.kind === "winner") borderClass = "border-l-[5px] border-l-success";
  if (state.kind === "broken_split")
    borderClass = "border-l-[5px]";

  let main: ReactNode = null;
  if (state.kind === "broken_split") {
    main = (
      <>
        <p className="text-[22px] font-bold leading-snug text-ink">
          Don&apos;t trust these results — the traffic split is off (
          {Math.round(state.controlShare)}% / {Math.round(state.variantShare)}
          %).
        </p>
        <p className="mt-2 text-base text-muted">
          Visitors aren&apos;t splitting evenly between the two versions, so
          every number above is suspect.
        </p>
      </>
    );
  } else if (state.kind === "too_early") {
    main = (
      <>
        <p className="tabular-nums text-[22px] font-bold leading-snug text-ink">
          Too early to call — {formatCount(state.totalBuyers)} buyers so far.
          Keep the test running.
        </p>
        <p className="mt-2 text-base text-muted">
          Not enough buyers yet for a reliable read.
        </p>
      </>
    );
  } else if (state.kind === "winner") {
    main = (
      <>
        <p className="text-[22px] font-bold leading-snug text-ink">
          Winner: {state.leaderLabel} —{" "}
          <span
            className="tabular-nums text-2xl"
            style={{ color: armColor(state.leaderArmIndex) }}
          >
            {formatMoney2(state.leaderRpv, currency)}
          </span>{" "}
          per person vs{" "}
          <span
            className="tabular-nums text-2xl"
            style={{ color: armColor(state.otherArmIndex) }}
          >
            {formatMoney2(state.otherRpv, currency)}
          </span>{" "}
          <LiftChip lift={state.lift} size="lg" /> at {state.confidencePercent}%
          confidence.
        </p>
        <p className="mt-2 text-base text-muted">
          Safe to switch every visitor to this version.
        </p>
      </>
    );
  } else {
    main = (
      <>
        <p className="text-[22px] font-bold leading-snug text-ink">
          {state.leaderLabel} is ahead —{" "}
          <span
            className="tabular-nums text-2xl"
            style={{ color: armColor(state.leaderArmIndex) }}
          >
            {formatMoney2(state.leaderRpv, currency)}
          </span>{" "}
          per person vs{" "}
          <span
            className="tabular-nums text-2xl"
            style={{ color: armColor(state.otherArmIndex) }}
          >
            {formatMoney2(state.otherRpv, currency)}
          </span>{" "}
          <LiftChip lift={state.lift} size="lg" />
        </p>
        <p className="tabular-nums mt-2 text-base text-muted">
          Too early to call a winner. Confidence is {state.confidencePercent}% —
          calling it needs 95%. Keep the test running.
        </p>
      </>
    );
  }

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-8 rounded-[14px] border border-border bg-surface px-7 py-6 ${borderClass}`}
      style={
        state.kind === "broken_split"
          ? { borderLeftColor: SPLIT_BAD }
          : undefined
      }
    >
      <div className="min-w-[min(100%,340px)] flex-1">{main}</div>
      <div className="min-w-[230px]">
        <p className="flex items-center justify-end gap-2 text-[15px] font-semibold text-ink">
          {splitHealthy ? (
            <span className="font-extrabold text-success" aria-hidden="true">
              ✓
            </span>
          ) : null}
          <span>
            Traffic split {Math.round(cShare)}% / {Math.round(vShare)}%
            {splitHealthy ? " — healthy" : report.srm.warn ? " — uneven" : ""}
          </span>
        </p>
        <div className="mt-2.5 flex h-[9px] overflow-hidden rounded-full bg-ink/10">
          <div
            className="h-full"
            style={{ width: `${cShare}%`, backgroundColor: armColor(0) }}
          />
          <div
            className="h-full"
            style={{ width: `${vShare}%`, backgroundColor: armColor(1) }}
          />
        </div>
        <p className="tabular-nums mt-2 flex flex-wrap items-center justify-end gap-x-3 gap-y-1 text-sm text-muted">
          <ArmLabel index={0}>
            {formatCount(control.funnel.viewedCheckout)} people
          </ArmLabel>
          <span aria-hidden="true">·</span>
          <ArmLabel index={1}>
            {formatCount(variant.funnel.viewedCheckout)} people
          </ArmLabel>
        </p>
      </div>
    </div>
  );
}

// ----------------------------------------------------------------------------
// Results + Offers tables
// ----------------------------------------------------------------------------

function MetricRow({
  label,
  info,
  controlValue,
  variantValue,
  controlBar,
  variantBar,
  diff,
  conf,
  liftRow = false,
  controlNode,
  variantNode,
}: {
  label: ReactNode;
  info?: string;
  controlValue?: ReactNode;
  variantValue?: ReactNode;
  controlBar: number;
  variantBar: number;
  diff: ReactNode;
  conf: ReactNode;
  liftRow?: boolean;
  controlNode?: ReactNode;
  variantNode?: ReactNode;
}) {
  // Stretch all five cells to one row track so the bottom border is continuous;
  // center content inside each cell on that shared axis.
  const cell = liftRow
    ? "flex items-center bg-surface-2 px-3.5 py-5"
    : "flex items-center border-b border-border px-3.5 py-5";
  const valueCell = liftRow
    ? "flex flex-col justify-center bg-surface-2 px-3.5 py-5"
    : "flex flex-col justify-center border-b border-border px-3.5 py-5";
  return (
    <div className="contents">
      <div
        className={`${cell} gap-2 text-base font-semibold text-ink${
          liftRow ? " rounded-l-xl" : ""
        }`}
      >
        <span>{label}</span>
        {info ? <InfoTooltip text={info} /> : null}
      </div>
      <div className={valueCell}>
        {controlNode ?? (
          <>
            <div
              className={`tabular-nums font-extrabold tracking-tight ${
                liftRow ? "text-[36px]" : "text-[30px]"
              }`}
              style={{ color: armColor(0) }}
            >
              {controlValue}
            </div>
            <ValBar index={0} ratio={controlBar} />
          </>
        )}
      </div>
      <div className={valueCell}>
        {variantNode ?? (
          <>
            <div
              className={`tabular-nums font-extrabold tracking-tight ${
                liftRow ? "text-[36px]" : "text-[30px]"
              }`}
              style={{ color: armColor(1) }}
            >
              {variantValue}
            </div>
            <ValBar index={1} ratio={variantBar} />
          </>
        )}
      </div>
      <div className={cell}>{diff}</div>
      <div className={`${cell}${liftRow ? " rounded-r-xl" : ""}`}>{conf}</div>
    </div>
  );
}

function ResultsTable({ report }: { report: SplitTestReport }) {
  const control = report.arms[0];
  const variant = report.arms[1];
  if (!control || !variant) return null;
  const currency = control.money.currency || "usd";

  const cPeople = control.funnel.viewedCheckout;
  const vPeople = variant.funnel.viewedCheckout;
  const cBuyers = control.funnel.purchased;
  const vBuyers = variant.funnel.purchased;
  const cRev = control.money.revenueMinorUnits;
  const vRev = variant.money.revenueMinorUnits;
  const cAov = moneyOrZero(control.money.aovMinorUnits);
  const vAov = moneyOrZero(variant.money.aovMinorUnits);
  const cRpv = moneyOrZero(control.money.revenuePerVisitorMinorUnits);
  const vRpv = moneyOrZero(variant.money.revenuePerVisitorMinorUnits);
  const cFt = control.funnel.firstTimeCustomers;
  const vFt = variant.funnel.firstTimeCustomers;
  const cRate = pctOrZero(control.funnel.purchaseRate);
  const vRate = pctOrZero(variant.funnel.purchaseRate);

  const maxPeople = Math.max(cPeople, vPeople, 1);
  const maxBuyers = Math.max(cBuyers, vBuyers, 1);
  const maxRate = Math.max(cRate, vRate, 1);
  const maxRev = Math.max(cRev, vRev, 1);
  const maxAov = Math.max(cAov, vAov, 1);
  const maxRpv = Math.max(cRpv, vRpv, 1);
  const maxFt = Math.max(cFt, vFt, 1);

  const dash = (
    <span
      className="text-lg font-medium text-muted"
      title="Raw counts follow the traffic split — compare the rates below."
    >
      —
    </span>
  );

  return (
    <section className="flex flex-col gap-3.5">
      <div className="flex items-center gap-2.5">
        <h2 className="text-2xl font-semibold text-ink">Results</h2>
        <InfoTooltip text="Every money number here is the whole order: the main product, the order bump and the upsells." />
      </div>
      <div className="rounded-[14px] border border-border bg-surface px-2 py-5 sm:px-4">
        <div className="grid grid-cols-1 items-stretch sm:grid-cols-[220px_1fr_1fr_160px_130px]">
          <div className="hidden border-b border-border px-3.5 pb-3.5 text-[15px] font-semibold text-muted sm:block" />
          <div className="hidden items-center border-b border-border px-3.5 pb-3.5 text-[15px] font-semibold text-muted sm:flex">
            <ArmLabel index={0}>
              <span className="text-ink">{control.armLabel}</span>{" "}
              <span className="font-medium text-muted">· control</span>
            </ArmLabel>
          </div>
          <div className="hidden items-center border-b border-border px-3.5 pb-3.5 text-[15px] font-semibold text-muted sm:flex">
            <ArmLabel index={1}>
              <span className="text-ink">{variant.armLabel}</span>
            </ArmLabel>
          </div>
          <div className="hidden border-b border-border px-3.5 pb-3.5 text-[15px] font-semibold leading-tight text-muted sm:block">
            Difference
            <br />
            <span className="font-medium">vs control</span>
          </div>
          <div className="hidden border-b border-border px-3.5 pb-3.5 text-[15px] font-semibold text-muted sm:block">
            Confidence
          </div>

          <MetricRow
            label="People"
            info="Everyone who was put into the test."
            controlValue={formatCount(cPeople)}
            variantValue={formatCount(vPeople)}
            controlBar={cPeople / maxPeople}
            variantBar={vPeople / maxPeople}
            diff={dash}
            conf={<span className="text-lg font-medium text-muted">—</span>}
          />
          <MetricRow
            label="Buyers"
            info="People who completed the checkout payment."
            controlValue={formatCount(cBuyers)}
            variantValue={formatCount(vBuyers)}
            controlBar={cBuyers / maxBuyers}
            variantBar={vBuyers / maxBuyers}
            diff={dash}
            conf={<span className="text-lg font-medium text-muted">—</span>}
          />
          <MetricRow
            label="Purchase rate"
            info="Buyers ÷ people. The share who completed payment."
            controlValue={formatPercent1(cRate)}
            variantValue={formatPercent1(vRate)}
            controlBar={cRate / maxRate}
            variantBar={vRate / maxRate}
            diff={<DiffText lift={liftVsControl(cRate, vRate)} />}
            conf={
              <ConfText conf={rateConfidence(cBuyers, cPeople, vBuyers, vPeople)} />
            }
          />
          <MetricRow
            label="Revenue"
            info="All money from each version: the main product, the order bump and the upsells."
            controlValue={formatMoney0(cRev, currency)}
            variantValue={formatMoney0(vRev, currency)}
            controlBar={cRev / maxRev}
            variantBar={vRev / maxRev}
            diff={<DiffText lift={liftVsControl(cRev, vRev)} />}
            conf={
              <span
                className="text-lg font-medium text-muted"
                title="Totals depend on how many people each version got — the per-person line below is the fair comparison."
              >
                —
              </span>
            }
          />
          <MetricRow
            label="Average order"
            info="Revenue ÷ buyers. What the average buyer spends."
            controlValue={formatMoney2(cAov, currency)}
            variantValue={formatMoney2(vAov, currency)}
            controlBar={cAov / maxAov}
            variantBar={vAov / maxAov}
            diff={<DiffText lift={liftVsControl(cAov, vAov)} />}
            conf={
              <ConfText
                conf={moneyConfidence(
                  cRev,
                  control.money.buyerRevenueSumSqMinorUnits,
                  cBuyers,
                  vRev,
                  variant.money.buyerRevenueSumSqMinorUnits,
                  vBuyers
                )}
              />
            }
          />
          <MetricRow
            label="First-time customers"
            info="Buyers who had never bought from us before."
            controlValue={formatCount(cFt)}
            variantValue={formatCount(vFt)}
            controlBar={cFt / maxFt}
            variantBar={vFt / maxFt}
            diff={
              <DiffText
                lift={liftVsControl(
                  cPeople > 0 ? cFt / cPeople : 0,
                  vPeople > 0 ? vFt / vPeople : 0
                )}
              />
            }
            conf={
              <ConfText conf={rateConfidence(cFt, cPeople, vFt, vPeople)} />
            }
          />
          <MetricRow
            label="$ per person"
            liftRow
            controlValue={formatMoney2(cRpv, currency)}
            variantValue={formatMoney2(vRpv, currency)}
            controlBar={cRpv / maxRpv}
            variantBar={vRpv / maxRpv}
            diff={<DiffText lift={liftVsControl(cRpv, vRpv)} />}
            conf={
              <ConfText
                conf={moneyConfidence(
                  cRev,
                  control.money.personRevenueSumSqMinorUnits,
                  cPeople,
                  vRev,
                  variant.money.personRevenueSumSqMinorUnits,
                  vPeople
                )}
              />
            }
          />
        </div>
      </div>
    </section>
  );
}

function OffersTable({ report }: { report: SplitTestReport }) {
  const control = report.arms[0];
  const variant = report.arms[1];
  if (!control || !variant) return null;
  const currency = control.money.currency || "usd";
  // KIT-012: the monthly plan's line is left out while the plan is off.
  const offers = control.money.offers.filter(
    (o) => kitConfig.monthlyPlan || o.key !== "fire",
  );

  return (
    <section className="flex flex-col gap-3.5">
      <div className="flex items-center gap-2.5">
        <h2 className="text-2xl font-semibold text-ink">Offers</h2>
        <InfoTooltip text="How each offer in the funnel performed under each version. Take rate = takers ÷ the people who saw that offer." />
      </div>
      <div className="rounded-[14px] border border-border bg-surface px-2 py-5 sm:px-4">
        <div className="grid grid-cols-1 items-stretch sm:grid-cols-[250px_1fr_1fr_160px_130px]">
          <div className="hidden border-b border-border px-3.5 pb-3.5 sm:block" />
          <div className="hidden items-center border-b border-border px-3.5 pb-3.5 text-[15px] font-semibold text-muted sm:flex">
            <ArmLabel index={0}>
              <span className="text-ink">{control.armLabel}</span>{" "}
              <span className="font-medium text-muted">· control</span>
            </ArmLabel>
          </div>
          <div className="hidden items-center border-b border-border px-3.5 pb-3.5 text-[15px] font-semibold text-muted sm:flex">
            <ArmLabel index={1}>
              <span className="text-ink">{variant.armLabel}</span>
            </ArmLabel>
          </div>
          <div className="hidden border-b border-border px-3.5 pb-3.5 text-[15px] font-semibold leading-tight text-muted sm:block">
            Difference
            <br />
            <span className="font-medium">vs control</span>
          </div>
          <div className="hidden border-b border-border px-3.5 pb-3.5 text-[15px] font-semibold text-muted sm:block">
            Confidence
          </div>

          {offers.map((o) => {
            const v = variant.money.offers.find((x) => x.key === o.key) ?? o;
            const cRate = pctOrZero(o.takeRate);
            const vRate = pctOrZero(v.takeRate);
            const maxRate = Math.max(cRate, vRate, 1);
            const cSub =
              o.revenueMinorUnits === 0
                ? `${formatCount(o.accepted)} trials`
                : `${formatCount(o.accepted)} takers · ${formatMoney0(o.revenueMinorUnits, currency)}`;
            const vSub =
              v.revenueMinorUnits === 0
                ? `${formatCount(v.accepted)} trials`
                : `${formatCount(v.accepted)} takers · ${formatMoney0(v.revenueMinorUnits, currency)}`;
            const cell =
              "flex items-center border-b border-border px-3.5 py-5";
            const valueCell =
              "flex flex-col justify-center border-b border-border px-3.5 py-5";
            return (
              <div key={o.key} className="contents">
                <div
                  className={`${cell} text-base font-semibold text-ink`}
                >
                  <span>
                    {offerName(o.name)}
                    <small className="mt-0.5 block text-sm font-medium text-muted">
                      {OFFER_SUBLABEL[o.key] ?? ""}
                    </small>
                  </span>
                </div>
                <div className={valueCell}>
                  <div
                    className="tabular-nums text-[23px] font-extrabold"
                    style={{ color: armColor(0) }}
                  >
                    {formatPercent1(cRate)}
                  </div>
                  <p className="tabular-nums mt-0.5 text-[15px] font-medium text-muted">
                    {cSub}
                  </p>
                  <ValBar index={0} ratio={cRate / maxRate} />
                </div>
                <div className={valueCell}>
                  <div
                    className="tabular-nums text-[23px] font-extrabold"
                    style={{ color: armColor(1) }}
                  >
                    {formatPercent1(vRate)}
                  </div>
                  <p className="tabular-nums mt-0.5 text-[15px] font-medium text-muted">
                    {vSub}
                  </p>
                  <ValBar index={1} ratio={vRate / maxRate} />
                </div>
                <div className={cell}>
                  <DiffText lift={liftVsControl(cRate, vRate)} />
                </div>
                <div className={cell}>
                  <ConfText
                    conf={rateConfidence(
                      o.accepted,
                      o.shown,
                      v.accepted,
                      v.shown
                    )}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

// ----------------------------------------------------------------------------
// Index card
// ----------------------------------------------------------------------------

export function SplitTestIndexCard({
  report,
  modeQuery,
}: {
  report: SplitTestReport;
  modeQuery: string;
}) {
  const { test, arms } = report;
  const control = arms[0];
  const variant = arms[1];
  if (!control || !variant) return null;
  const currency = control.money.currency || "usd";
  const href = `/admin/split-tests/${encodeURIComponent(test.key)}${modeQuery}`;

  const cRpv = moneyOrZero(control.money.revenuePerVisitorMinorUnits);
  const vRpv = moneyOrZero(variant.money.revenuePerVisitorMinorUnits);
  const cRate = pctOrZero(control.funnel.purchaseRate);
  const vRate = pctOrZero(variant.funnel.purchaseRate);
  const cRev = control.money.revenueMinorUnits;
  const vRev = variant.money.revenueMinorUnits;

  const rpvLift = liftVsControl(cRpv, vRpv);
  const rateLift = liftVsControl(cRate, vRate);
  const revLift = liftVsControl(cRev, vRev);
  const rpvConf = moneyConfidence(
    cRev,
    control.money.personRevenueSumSqMinorUnits,
    control.funnel.viewedCheckout,
    vRev,
    variant.money.personRevenueSumSqMinorUnits,
    variant.funnel.viewedCheckout
  );
  const rateConf = rateConfidence(
    control.funnel.purchased,
    control.funnel.viewedCheckout,
    variant.funnel.purchased,
    variant.funnel.viewedCheckout
  );

  return (
    <li>
      <ModePreservingLink
        href={href}
        className="block rounded-[14px] border border-border bg-surface px-5 py-5 transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:px-6"
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3.5">
          <div className="flex flex-wrap items-baseline gap-3.5">
            <h2 className="text-[23px] font-semibold text-ink">{test.name}</h2>
            <span className="text-[17px] font-bold text-link">Open ›</span>
          </div>
          <div className="flex flex-wrap items-center gap-3.5">
            <span className="text-sm text-muted">
              Created {formatCreatedAt(test.created_at)}
            </span>
            <StatusPill status={test.status} />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-left">
            <thead>
              <tr className="border-b border-border text-sm font-semibold text-muted">
                <th className="w-[290px] px-3.5 py-2.5 font-semibold">Version</th>
                <th className="px-3.5 py-2.5 font-semibold">$ per person</th>
                <th className="px-3.5 py-2.5 font-semibold">Purchase rate</th>
                <th className="px-3.5 py-2.5 font-semibold">Revenue</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              <tr className="border-b border-border">
                <td className="whitespace-nowrap px-3.5 py-3.5 text-base font-semibold text-ink">
                  <ArmLabel index={0}>
                    {control.armLabel}{" "}
                    <span className="font-medium text-muted">· control</span>
                  </ArmLabel>
                </td>
                <td className="px-3.5 py-3.5">
                  <span
                    className="text-[22px] font-extrabold"
                    style={{ color: armColor(0) }}
                  >
                    {formatMoney2(cRpv, currency)}
                  </span>
                </td>
                <td className="px-3.5 py-3.5">
                  <span
                    className="text-[22px] font-extrabold"
                    style={{ color: armColor(0) }}
                  >
                    {formatPercent1(cRate)}
                  </span>
                </td>
                <td className="px-3.5 py-3.5">
                  <span
                    className="text-[22px] font-extrabold"
                    style={{ color: armColor(0) }}
                  >
                    {formatMoney0(cRev, currency)}
                  </span>
                </td>
              </tr>
              <tr className="border-b border-border">
                <td className="whitespace-nowrap px-3.5 py-3.5 text-base font-semibold text-ink">
                  <ArmLabel index={1}>{variant.armLabel}</ArmLabel>
                </td>
                <td className="px-3.5 py-3.5">
                  <span
                    className="text-[22px] font-extrabold"
                    style={{ color: armColor(1) }}
                  >
                    {formatMoney2(vRpv, currency)}
                  </span>
                </td>
                <td className="px-3.5 py-3.5">
                  <span
                    className="text-[22px] font-extrabold"
                    style={{ color: armColor(1) }}
                  >
                    {formatPercent1(vRate)}
                  </span>
                </td>
                <td className="px-3.5 py-3.5">
                  <span
                    className="text-[22px] font-extrabold"
                    style={{ color: armColor(1) }}
                  >
                    {formatMoney0(vRev, currency)}
                  </span>
                </td>
              </tr>
              <tr>
                <td className="px-3.5 py-3.5" />
                <td className="px-3.5 py-3.5">
                  <LiftChip lift={rpvLift} />
                  {rpvConf.kind === "value" ? (
                    <span className="ml-2.5 text-sm font-semibold text-muted">
                      {rpvConf.percent}% confidence
                    </span>
                  ) : null}
                </td>
                <td className="px-3.5 py-3.5">
                  <LiftChip lift={rateLift} />
                  {rateConf.kind === "value" ? (
                    <span className="ml-2.5 text-sm font-semibold text-muted">
                      {rateConf.percent}% confidence
                    </span>
                  ) : null}
                </td>
                <td className="px-3.5 py-3.5">
                  <LiftChip lift={revLift} />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </ModePreservingLink>
    </li>
  );
}

// ----------------------------------------------------------------------------
// Detail page root
// ----------------------------------------------------------------------------

export function SplitTestDetailReport({
  report,
  showToggle = true,
  filters,
  mode = "live",
}: {
  report: SplitTestReport;
  showToggle?: boolean;
  filters?: ReactNode;
  mode?: "live" | "dummy";
}) {
  const { test } = report;

  return (
    <div className="flex flex-col gap-11">
      {/* Meta row only — title + Live/Dummy live in the shared AdminHeader. */}
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <StatusPill status={test.status} />
          <span className="inline-flex items-center gap-1.5 text-[15px] text-muted">
            About this test
            <InfoTooltip text={aboutThisTestText(report)} />
          </span>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          {filters}
          {showToggle && (
            <SplitTestStatusToggle testKey={test.key} status={test.status} />
          )}
        </div>
      </div>

      <CallStrip report={report} />
      <ResultsTable report={report} />

      <section className="flex flex-col gap-3.5">
        <div className="flex items-center gap-2.5">
          <h2 className="text-2xl font-semibold text-ink">
            $ per person over time
          </h2>
          <InfoTooltip text="Running average per person since the test started. Lines still crossing = too early. Separated and flat = settled." />
        </div>
        <RevenuePerPersonChart
          seriesSource={report.seriesSource}
          mode={mode}
          arms={report.arms.map((a: ArmReport, i) => ({
            armKey: a.armKey,
            armLabel: a.armLabel,
            isControl: i === 0,
          }))}
        />
      </section>

      <OffersTable report={report} />
    </div>
  );
}
