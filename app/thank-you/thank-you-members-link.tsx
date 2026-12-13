"use client";

import Link from "next/link";
import { track } from "@/lib/tracking/track";

export default function ThankYouMembersLink() {
  return (
    <Link
      href="/members"
      onClick={() => {
        try {
          track("thankyou_members_clicked");
        } catch {}
      }}
      className="mt-2 inline-flex min-h-12 w-full max-w-xs cursor-pointer items-center justify-center rounded-[10px] bg-accent px-5 py-3.5 font-semibold text-accent-ink transition-colors hover:bg-accent-hover active:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
    >
      Go to members area
    </Link>
  );
}
