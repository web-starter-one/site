import TemplateSalesPage, { type TemplateSalesPageProps } from "../template-sales-page";

// KIT-018 (J45): version 1 of the sales page is the generic template.
// KIT-019 (J46): it is the light version.

export type SalesPageProps = Omit<TemplateSalesPageProps, "stickyBar" | "theme" | "layout">;

export default function SalesPageVideo(props: SalesPageProps) {
  return <TemplateSalesPage {...props} theme="light" />;
}
