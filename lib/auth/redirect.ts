import { headers } from "next/headers";
import { redirect } from "next/navigation";

const DEFAULT_DESTINATION = "/members";

// Set by proxy.ts on every request (it mutates the same NextRequest that
// updateSession() then forwards downstream), so any server-side guard can
// read the page a visitor was actually trying to reach without every
// page having to thread its own path through by hand.
const REQUESTED_PATH_HEADER = "x-invoke-path";

export async function getRequestedPath(): Promise<string | null> {
  const headerList = await headers();
  return headerList.get(REQUESTED_PATH_HEADER);
}

// Only ever send someone to a path on this same site — never let a
// caller-supplied (or hand-crafted) ?next= value send a signed-in user
// off-site after login. "Safe" means: a single leading "/" (not "//...",
// which browsers treat as protocol-relative to another host) and no
// "://" anywhere in it.
export function resolveSafeDestination(
  next: string | null | undefined,
  fallback: string = DEFAULT_DESTINATION
): string {
  if (!next) return fallback;
  if (!next.startsWith("/") || next.startsWith("//")) return fallback;
  if (next.includes("://")) return fallback;
  return next;
}

// Drop-in replacement for redirect("/login") in every server-side guard —
// carries the page the visitor was actually trying to reach as ?next=, so
// /login (and the Google/email auth round trip behind it) can send them
// back there afterward instead of always landing on /members.
export async function redirectToLogin(): Promise<never> {
  const requested = await getRequestedPath();
  const destination = resolveSafeDestination(requested);
  if (destination === DEFAULT_DESTINATION) {
    redirect("/login");
  }
  redirect(`/login?next=${encodeURIComponent(destination)}`);
}
