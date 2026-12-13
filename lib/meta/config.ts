/** Public Meta Pixel ID. Unset → no pixel markup, nowhere. */
export function getMetaPixelId(): string | null {
  const id = process.env.NEXT_PUBLIC_META_PIXEL_ID?.trim();
  return id ? id : null;
}

/**
 * Routes that load the base pixel (and its PageView): the public funnel only.
 * Admin and members routes stay pixel-free.
 */
export function isMetaPixelFunnelPath(pathname: string): boolean {
  if (
    pathname === "/" ||
    pathname === "/checkout" ||
    pathname === "/thank-you"
  ) {
    return true;
  }
  return pathname === "/order" || pathname.startsWith("/order/");
}

/**
 * Funnel pages where we know the signed-in buyer's email and can pass
 * it to fbq('init') for advanced matching. Sales `/` is excluded even
 * if a session exists.
 */
export function isMetaPixelAdvancedMatchingPath(pathname: string): boolean {
  return (
    pathname === "/checkout" ||
    pathname === "/thank-you" ||
    pathname === "/order" ||
    pathname.startsWith("/order/")
  );
}
