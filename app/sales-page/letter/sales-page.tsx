import TemplateSalesPage, { type TemplateSalesPageProps } from "../template-sales-page";

// KIT-034 (J64): the letter page. The same template without the video and
// without the comments: a headline, a subheadline, then the copy.

export type SalesPageProps = Omit<TemplateSalesPageProps, "stickyBar" | "theme" | "layout">;

export default function SalesPageLetter(props: SalesPageProps) {
  return <TemplateSalesPage {...props} theme="light" layout="letter" />;
}
