"use client";

import type { ReactNode } from "react";
import styles from "@/app/sales-page/sales-page.module.css";
import type { UpsellOfferStatus } from "@/lib/upsell/use-upsell-offer";

export default function AcceptButton({
  status,
  disabled,
  onAccept,
  children,
}: {
  status: UpsellOfferStatus;
  disabled: boolean;
  onAccept: () => void;
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onAccept}
      disabled={disabled}
      className={`${styles.cta} ${styles.ui}`}
    >
      {status === "processing"
        ? "Adding to your order…"
        : (children ?? "YES, ADD THIS TO MY ORDER!")}
    </button>
  );
}
