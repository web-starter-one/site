"use client";

import { useEffect } from "react";
import { track } from "@/lib/tracking/track";

export default function MembersProductTracker({
  productKey,
  owned,
}: {
  productKey: string;
  owned: boolean;
}) {
  useEffect(() => {
    try {
      track("members_product_opened", {
        product_key: productKey,
        owned,
      });
    } catch {}
  }, [productKey, owned]);

  return null;
}
