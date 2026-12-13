"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { ComponentProps, ReactNode } from "react";

/**
 * Like next/link, but keeps `?data=dummy` (or any current `data` param)
 * when navigating between split-test pages so Dummy/Live survives.
 */
export default function ModePreservingLink({
  href,
  children,
  className,
  preserveAll = false,
  ...rest
}: {
  href: string;
  children: ReactNode;
  className?: string;
  preserveAll?: boolean;
} & Omit<ComponentProps<typeof Link>, "href">) {
  const searchParams = useSearchParams();

  const [path, existing] = href.split("?");
  const params = new URLSearchParams(existing ?? "");

  if (preserveAll) {
    for (const [key, value] of searchParams.entries()) {
      if (!params.has(key)) {
        params.set(key, value);
      }
    }
  } else {
    const data = searchParams.get("data");
    const includeTest = searchParams.get("include_test");
    const period = searchParams.get("period");
    const from = searchParams.get("from");
    const to = searchParams.get("to");

    if (data && !params.has("data")) {
      params.set("data", data);
    }
    if (includeTest && !params.has("include_test")) {
      params.set("include_test", includeTest);
    }
    if (period && !params.has("period")) {
      params.set("period", period);
    }
    if (from && !params.has("from")) {
      params.set("from", from);
    }
    if (to && !params.has("to")) {
      params.set("to", to);
    }
  }
  const query = params.toString();
  const nextHref = query ? `${path}?${query}` : path;

  return (
    <Link href={nextHref} className={className} {...rest}>
      {children}
    </Link>
  );
}
