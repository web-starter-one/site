"use client";

import type { ReactNode } from "react";
import styles from "@/app/sales-page/sales-page.module.css";
import type { UpsellOfferStatus } from "@/lib/upsell/use-upsell-offer";

export default function DeclineLink({
  status,
  onDecline,
  children,
}: {
  status: UpsellOfferStatus;
  onDecline: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onDecline}
      disabled={status === "processing"}
      className={`${styles.decline} ${styles.ui}`}
    >
      {children}
    </button>
  );
}
