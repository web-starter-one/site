import { V2_STICKY_BAR_REVEALED_COOKIE } from "@/lib/tracking/cookies";
import TemplateSalesPage, { type TemplateSalesPageProps } from "../template-sales-page";
import { V2_CTA_TIMEOUT_MS } from "../sticky-buy-bar";

// KIT-018 (J45): version 2 of the sales page is the same generic template.
// KIT-019 (J46): it is the dark version, in the style of a video site. It
// also keeps its own way of showing the sticky bar.

export type SalesPageProps = Omit<TemplateSalesPageProps, "stickyBar" | "theme" | "layout"> & {
  initialStickyBarVisible?: boolean;
};

export default function SalesPageVideoDark({
  initialStickyBarVisible = false,
  ...props
}: SalesPageProps) {
  return (
    <TemplateSalesPage
      {...props}
      theme="dark"
      stickyBar={{
        timeoutMs: V2_CTA_TIMEOUT_MS,
        initialVisible: initialStickyBarVisible,
        rememberRevealCookie: props.isAdmin ? null : V2_STICKY_BAR_REVEALED_COOKIE,
      }}
    />
  );
}
