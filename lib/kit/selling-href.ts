import { kitConfig } from "@/kit.config";

/**
 * KIT-025: a link from one selling page to another. While selling is off
 * only the admin sees these pages, as templates, and the link keeps the
 * admin inside the look by carrying preview=1. Once selling is on it is the
 * plain address.
 */
export function sellingHref(path: string): string {
  if (kitConfig.selling) return path;
  return `${path}${path.includes("?") ? "&" : "?"}preview=1`;
}
