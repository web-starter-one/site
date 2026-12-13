import type { AdminDataMode } from "./data-mode";
import {
  VSL_MILESTONE_PERCENTS,
  vslMilestoneActionId,
  vslMutedMilestoneActionId,
  vslReachedLabel,
  vslMutedReachedLabel,
  orderMilestoneActionId,
  orderMutedMilestoneActionId,
  type VslMilestonePercent,
} from "@/lib/sales/vsl-playback";
import { UPSELL_PAGES } from "@/lib/upsell/config";
import { MEMBER_CATALOG } from "@/lib/products/member-catalog";
import { TEMPLATE_UPSELLS } from "@/lib/sales/template-upsells";

export type EventReportGroup =
  | "visitors"
  | "video"
  | "muted_playback"
  | "sections"
  | "comments"
  | "buy"
  | "result"
  | "order_k7m2qx"
  | "order_n4wp8c";

export const EVENT_GROUP_ORDER: EventReportGroup[] = [
  "visitors",
  "video",
  "muted_playback",
  "sections",
  "comments",
  "buy",
  "result",
  "order_k7m2qx",
  "order_n4wp8c",
];

export const EVENT_GROUP_LABEL: Record<EventReportGroup, string> = {
  visitors: "Visitors",
  video: "Video",
  muted_playback: "Muted Playback",
  sections: "Page sections",
  comments: "Comments",
  buy: "Buy buttons",
  result: "Result",
  order_k7m2qx: MEMBER_CATALOG["upsell-1"].title,
  order_n4wp8c: MEMBER_CATALOG["upsell-2"].title,
};

export type EventReportSortKey =
  | "action"
  | "people"
  | "rate"
  | "costPerPerson"
  | "costTotal"
  | "revenuePerPerson"
  | "revenue";

export type EventReportRow = {
  id: string;
  label: string;
  group: EventReportGroup;
  order: number;
  people: number;
  rate: number | null;
  costPerPersonMinorUnits: number | null;
  costTotalMinorUnits: number | null;
  revenueMinorUnits: number;
  revenuePerPersonMinorUnits: number | null;
  info?: string;
};

export type EventReportFacetOption = {
  id: string;
  name: string;
};

export type EventReportFacets = {
  adAccounts: { accountId: string; displayName: string }[];
  campaigns: (string | EventReportFacetOption)[];
  adsets: (string | EventReportFacetOption)[];
  ads: (string | EventReportFacetOption)[];
  salesPages: (string | { value: string; label: string })[];
  sources: string[];
};

export type EventReportData = {
  mode: AdminDataMode;
  periodText: string;
  facets: EventReportFacets;
  visitorCount: number;
  currency: string;
  adSpendAvailable: boolean;
  rows: EventReportRow[];
  checks: EventsChecksData;
  filterSummary: string;
};

export type EventsChecksData = {
  metaConfirmed: number;
  metaTotal: number;
  metaUnconfirmedCheckoutAt: string[];
  pixelFired: number;
  pixelVisited: number;
  pixelMeasuredSince: string | null;
  pageErrorCount: number;
  pageErrorIgnored: number;
  pageErrors: { message: string; page: string; at: string }[];
};

export const PIXEL_FIRED_CHECK_INFO =
  "Visitors whose browser actually sent Meta's PageView, counted from when this tracking began. Visitors whose browser blocked it can only be counted by our server. A gap is expected on iPhone and in-app browsers; a sudden drop to zero is not.";

export const META_PURCHASE_CHECK_INFO =
  "Real purchases in this period that Meta has confirmed receiving. Every purchase should be confirmed within 20 minutes of checkout. One that isn't is still being retried automatically; if it stays unconfirmed, something is wrong.";

export const PAGE_ERROR_CHECK_INFO =
  "Errors thrown in visitors' browsers on the sales, checkout and order pages in the last 24 hours, whatever period is selected above. Zero is normal. Known crawler signatures are counted separately as ignored.";

export const REGISTERED_STAGE_INFO =
  "Signed in and reached the card form. Everyone here saw the payment fields.";

export type ActionKind =
  | { type: "page_view_sales" }
  | { type: "event"; eventName: string }
  | { type: "milestone"; percent: VslMilestonePercent; embedId: string | null }
  | { type: "muted_milestone"; percent: VslMilestonePercent; embedId: string | null }
  | { type: "section"; section: string }
  | { type: "buy"; control: string }
  | { type: "purchased" }
  | { type: "not_unmuted" };

export type VslMilestoneSource = {
  embedId: string | null;
  durationSeconds: number | null;
};

export type ActionDef = {
  id: string;
  group: EventReportGroup;
  label: string;
  kind: ActionKind;
  info?: string;
};

export function salesActionDefs(
  milestoneSources: readonly VslMilestoneSource[] = [
    { embedId: null, durationSeconds: null },
  ],
  orderDurations?: Map<string, number> | Record<string, number | null>
): ActionDef[] {
  const sources =
    milestoneSources.length > 0
      ? milestoneSources
      : [{ embedId: null, durationSeconds: null }];

  const getOrderDuration = (embedId: string): number | null => {
    if (!orderDurations) return null;
    if (orderDurations instanceof Map) {
      return orderDurations.get(embedId) ?? null;
    }
    return orderDurations[embedId] ?? null;
  };

  const videoAfterUnmute: ActionDef[] = sources.flatMap((source) =>
    VSL_MILESTONE_PERCENTS.map((percent) => ({
      id: vslMilestoneActionId(percent, source.embedId),
      group: "video" as const,
      label: vslReachedLabel(percent, source.durationSeconds),
      kind: {
        type: "milestone" as const,
        percent,
        embedId: source.embedId,
      },
    }))
  );

  const videoMutedMilestones: ActionDef[] = sources.flatMap((source) =>
    VSL_MILESTONE_PERCENTS.map((percent) => ({
      id: vslMutedMilestoneActionId(percent, source.embedId),
      group: "muted_playback" as const,
      label: vslMutedReachedLabel(percent, source.durationSeconds),
      kind: {
        type: "muted_milestone" as const,
        percent,
        embedId: source.embedId,
      },
    }))
  );

  const orderPageDefs: ActionDef[] = UPSELL_PAGES.flatMap((page) => {
    const group = `order_${page.token}` as EventReportGroup;
    const embedId = TEMPLATE_UPSELLS[page.content].videoEmbedId;
    const duration = getOrderDuration(embedId);

    const unmutedMilestones: ActionDef[] = VSL_MILESTONE_PERCENTS.map((percent) => ({
      id: orderMilestoneActionId(page.token, percent, embedId),
      group,
      label: vslReachedLabel(percent, duration),
      kind: {
        type: "milestone" as const,
        percent,
        embedId,
      },
    }));

    const mutedMilestones: ActionDef[] = VSL_MILESTONE_PERCENTS.map((percent) => ({
      id: orderMutedMilestoneActionId(page.token, percent, embedId),
      group,
      label: vslMutedReachedLabel(percent, duration),
      kind: {
        type: "muted_milestone" as const,
        percent,
        embedId,
      },
    }));

    return [
      {
        id: `order_${page.token}_not_unmuted`,
        group,
        label: "Did not unmute the video",
        kind: { type: "not_unmuted" as const },
      },
      {
        id: `order_${page.token}_unmuted`,
        group,
        label: "Unmuted the video",
        kind: { type: "event" as const, eventName: "vsl_unmuted" },
      },
      ...unmutedMilestones,
      {
        id: `order_${page.token}_completed`,
        group,
        label: "Watched the video to the end",
        kind: { type: "event" as const, eventName: "vsl_completed" },
      },
      ...mutedMilestones,
    ];
  });

  const defs: ActionDef[] = [
    {
      id: "visited",
      group: "visitors",
      label: "Visited the sales page",
      kind: { type: "page_view_sales" },
    },
    {
      id: "not_unmuted",
      group: "video",
      label: "Did not unmute the video",
      kind: { type: "not_unmuted" },
    },
    {
      id: "unmuted",
      group: "video",
      label: "Unmuted the video",
      kind: { type: "event", eventName: "vsl_unmuted" },
    },
    ...videoAfterUnmute,
    {
      id: "completed",
      group: "video",
      label: "Watched the video to the end",
      kind: { type: "event", eventName: "vsl_completed" },
    },
    ...videoMutedMilestones,
    {
      id: "section_top",
      group: "sections",
      label: "Top of the page",
      kind: { type: "page_view_sales" },
    },
    {
      id: "section_story",
      group: "sections",
      label: "Reached the $27,000 Blind Spot",
      kind: { type: "section", section: "story" },
    },
    {
      id: "section_offer",
      group: "sections",
      label: "Reached the offer",
      kind: { type: "section", section: "offer" },
    },
    {
      id: "section_bonuses",
      group: "sections",
      label: "Reached the bonuses",
      kind: { type: "section", section: "bonuses" },
    },
    {
      id: "section_guarantee",
      group: "sections",
      label: "Reached the guarantee",
      kind: { type: "section", section: "guarantee" },
    },
    {
      id: "section_final_cta",
      group: "sections",
      label: "Scrolled to the bottom",
      kind: { type: "section", section: "final_cta" },
    },
    {
      id: "comments_opened",
      group: "comments",
      label: "Opened the comments",
      kind: { type: "event", eventName: "comments_opened" },
    },
    {
      id: "comments_scrolled",
      group: "comments",
      label: "Scrolled the comments",
      kind: { type: "event", eventName: "comments_scrolled" },
    },
    {
      id: "comments_sorted",
      group: "comments",
      label: "Sorted the comments",
      kind: { type: "event", eventName: "comments_sorted" },
    },
    {
      id: "comment_input_focused",
      group: "comments",
      label: "Clicked into the comment box",
      kind: { type: "event", eventName: "comment_input_focused" },
    },
    {
      id: "comment_posted",
      group: "comments",
      label: "Posted a comment",
      kind: { type: "event", eventName: "comment_posted" },
    },
    {
      id: "comment_reaction",
      group: "comments",
      label: "Liked or disliked a comment",
      kind: { type: "event", eventName: "comment_reaction" },
    },
    {
      id: "buy_offer_card",
      group: "buy",
      label: "Clicked buy — offer card button",
      kind: { type: "buy", control: "offer_card" },
    },
    {
      id: "buy_final_cta",
      group: "buy",
      label: "Clicked buy — bottom button",
      kind: { type: "buy", control: "final_cta" },
    },
    {
      id: "buy_sticky_bar",
      group: "buy",
      label: "Clicked buy — sticky bar button",
      kind: { type: "buy", control: "sticky_bar" },
    },
    {
      id: "registered",
      group: "result",
      label: "Registered",
      kind: { type: "event", eventName: "checkout_viewed" },
    },
    {
      id: "purchased",
      group: "result",
      label: "Purchased",
      kind: { type: "purchased" },
    },
    ...orderPageDefs,
  ];

  return defs;
}

export function normalizeEventSort(
  value: string | undefined
): EventReportSortKey {
  if (
    value === "action" ||
    value === "people" ||
    value === "rate" ||
    value === "costPerPerson" ||
    value === "costTotal" ||
    value === "revenuePerPerson" ||
    value === "revenue"
  ) {
    return value;
  }
  return "action";
}

export function normalizeEventSortDir(
  value: string | undefined
): "asc" | "desc" {
  return value === "desc" ? "desc" : "asc";
}
