import Image from "next/image";
import Link from "next/link";
import { requireFireAppAccessOrSubscribe } from "@/lib/members/app-access";
import {
  APP_PLACEHOLDER_IMAGE,
  PRODUCT_CONTENT,
} from "@/lib/members/product-content";
import PageViewTracker from "@/lib/tracking/page-view-tracker";
import styles from "../members-area.module.css";

// KIT-001: the place for the member's own app.
// KIT-028 (J55): the app is one of the products, so its page starts like
// every product's page. Until a site puts its app here, the app's place
// shows a picture of an app.
export default async function MemberAppPage() {
  await requireFireAppAccessOrSubscribe();
  const content = PRODUCT_CONTENT["app"];

  return (
    <div className={`${styles.main} ${styles.productMain}`}>
      <PageViewTracker />

      <Link href="/members" className={styles.back}>
        All products
      </Link>
      <h1>{content.productName}</h1>
      <p className={styles.pageSummary}>{content.summary}</p>

      <div className={styles.app}>
        <Image
          src={APP_PLACEHOLDER_IMAGE}
          alt=""
          width={1216}
          height={684}
          unoptimized
          priority
        />
      </div>
    </div>
  );
}
