/**
 * Split-test confidence math (pinned formulas — do not substitute).
 *
 * Rate: two-proportion z-test with pooled SE.
 * Money: two-sample z from sample means + sample variances (n−1).
 * Φ: Abramowitz & Stegun 7.1.26 erf approximation.
 */

export type Lift =
  | { kind: "value"; changePercent: number; direction: "up" | "down" | "flat" }
  | { kind: "no_data" };

export type Confidence =
  | { kind: "value"; percent: number }
  | { kind: "none" };

/** Absolute lift of challenger vs control on the same basis. */
export function liftVsControl(control: number, variant: number): Lift {
  if (control === 0 && variant === 0) return { kind: "no_data" };
  if (control === 0) return { kind: "no_data" };
  const changePercent = ((variant - control) / Math.abs(control)) * 100;
  if (Math.abs(changePercent) < 0.5) {
    return { kind: "value", changePercent: 0, direction: "flat" };
  }
  return {
    kind: "value",
    changePercent,
    direction: changePercent > 0 ? "up" : "down",
  };
}

/**
 * Standard normal CDF via Abramowitz & Stegun 7.1.26.
 * For z ≥ 0: Φ(z) = 0.5 · (1 + erf(z/√2)).
 * For z < 0: Φ(z) = 1 − Φ(−z).
 */
export function standardNormalCdf(z: number): number {
  if (!Number.isFinite(z)) return 0.5;
  if (z < 0) return 1 - standardNormalCdf(-z);
  const x = z / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erfApprox =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t -
      0.284496736) *
      t +
      0.254829592) *
      t *
      Math.exp(-x * x));
  return 0.5 * (1 + erfApprox);
}

/** Confidence = Φ(|z|) × 100, whole percent. */
export function confidenceFromZ(z: number): Confidence {
  if (!Number.isFinite(z)) return { kind: "none" };
  const percent = Math.round(standardNormalCdf(Math.abs(z)) * 100);
  return { kind: "value", percent };
}

/**
 * Rate confidence (purchase rate, offer take rate, first-time rate).
 * Requires ≥10 successes and ≥10 failures in EACH arm; else "—".
 */
export function rateConfidence(
  x1: number,
  n1: number,
  x2: number,
  n2: number
): Confidence {
  if (n1 <= 0 || n2 <= 0) return { kind: "none" };
  if (x1 < 10 || n1 - x1 < 10 || x2 < 10 || n2 - x2 < 10) {
    return { kind: "none" };
  }
  const p1 = x1 / n1;
  const p2 = x2 / n2;
  const pooled = (x1 + x2) / (n1 + n2);
  const se = Math.sqrt(pooled * (1 - pooled) * (1 / n1 + 1 / n2));
  if (!(se > 0)) return { kind: "none" };
  return confidenceFromZ((p2 - p1) / se);
}

/**
 * Money confidence ($ per person over all people, or AOV over buyers).
 * variance_i = (Σr² − (Σr)²/n) / (n − 1)
 */
export function moneyConfidence(
  sumR1: number,
  sumSq1: number,
  n1: number,
  sumRArm2: number,
  sumSq2: number,
  n2: number
): Confidence {
  if (n1 < 2 || n2 < 2) return { kind: "none" };
  const m1 = sumR1 / n1;
  const m2 = sumRArm2 / n2;
  const s1sq = (sumSq1 - (sumR1 * sumR1) / n1) / (n1 - 1);
  const s2sq = (sumSq2 - (sumRArm2 * sumRArm2) / n2) / (n2 - 1);
  if (!(s1sq >= 0) || !(s2sq >= 0)) return { kind: "none" };
  const se = Math.sqrt(s1sq / n1 + s2sq / n2);
  if (!(se > 0)) return { kind: "none" };
  return confidenceFromZ((m2 - m1) / se);
}

/** Textbook validity floor for the call strip (buyers / non-buyers). */
export function rateFloorOk(purchased: number, people: number): boolean {
  return purchased >= 10 && people - purchased >= 10;
}

export type CallStripState =
  | {
      kind: "broken_split";
      controlShare: number;
      variantShare: number;
    }
  | {
      kind: "too_early";
      totalBuyers: number;
    }
  | {
      kind: "winner";
      leaderLabel: string;
      leaderRpv: number;
      otherRpv: number;
      lift: Lift;
      confidencePercent: number;
      leaderArmIndex: number;
      otherArmIndex: number;
    }
  | {
      kind: "leaning";
      leaderLabel: string;
      leaderRpv: number;
      otherRpv: number;
      lift: Lift;
      confidencePercent: number;
      leaderArmIndex: number;
      otherArmIndex: number;
    };

export function resolveCallStripState(input: {
  srmWarn: boolean;
  controlShare: number | null;
  variantShare: number | null;
  controlPeople: number;
  variantPeople: number;
  controlBuyers: number;
  variantBuyers: number;
  controlRpv: number | null;
  variantRpv: number | null;
  controlSumR: number;
  controlSumR2: number;
  variantSumR: number;
  variantSumR2: number;
  controlLabel: string;
  variantLabel: string;
}): CallStripState {
  const cShare = input.controlShare ?? 0;
  const vShare = input.variantShare ?? 0;
  if (input.srmWarn) {
    return {
      kind: "broken_split",
      controlShare: cShare,
      variantShare: vShare,
    };
  }

  if (
    !rateFloorOk(input.controlBuyers, input.controlPeople) ||
    !rateFloorOk(input.variantBuyers, input.variantPeople)
  ) {
    return {
      kind: "too_early",
      totalBuyers: input.controlBuyers + input.variantBuyers,
    };
  }

  const cRpv = input.controlRpv ?? 0;
  const vRpv = input.variantRpv ?? 0;
  const conf = moneyConfidence(
    input.controlSumR,
    input.controlSumR2,
    input.controlPeople,
    input.variantSumR,
    input.variantSumR2,
    input.variantPeople
  );
  const confidencePercent = conf.kind === "value" ? conf.percent : 0;

  const variantLeads = vRpv >= cRpv;
  const leaderLabel = variantLeads ? input.variantLabel : input.controlLabel;
  const leaderRpv = variantLeads ? vRpv : cRpv;
  const otherRpv = variantLeads ? cRpv : vRpv;
  const leaderArmIndex = variantLeads ? 1 : 0;
  const otherArmIndex = variantLeads ? 0 : 1;
  // Lift always challenger (arm 1) vs control (arm 0) on $ per person.
  const lift = liftVsControl(cRpv, vRpv);

  if (conf.kind === "value" && confidencePercent >= 95) {
    return {
      kind: "winner",
      leaderLabel,
      leaderRpv,
      otherRpv,
      lift,
      confidencePercent,
      leaderArmIndex,
      otherArmIndex,
    };
  }

  return {
    kind: "leaning",
    leaderLabel,
    leaderRpv,
    otherRpv,
    lift,
    confidencePercent,
    leaderArmIndex,
    otherArmIndex,
  };
}
