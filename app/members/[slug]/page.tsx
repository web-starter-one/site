import Link from "next/link";
import { redirect } from "next/navigation";
import { materialHref } from "@/lib/members/product-content";
import { requireProductOwnership } from "@/lib/members/require-product-ownership";
import { redirectToLogin } from "@/lib/auth/redirect";
import PageViewTracker from "@/lib/tracking/page-view-tracker";
import MemberVideoFrame from "../member-video";
import styles from "../members-area.module.css";
import MembersProductTracker from "./members-product-tracker";

// KIT-028 (J55): a product's page. A link back, the name and its one
// line, the product's videos one under the other, then its companion
// materials. What it shows
// comes from lib/members/product-content.ts.
//
// The access control runs through the shared requireProductOwnership
// check: a signed-in member who owns the product per public.purchases, or
// the admin account. Anyone else is sent to login, back to the members
// home, or to the buy sheet.
export default async function ProductPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const access = await requireProductOwnership(slug);

  if (!access.ok) {
    if (access.status === 401) {
      await redirectToLogin();
    }
    if (access.status === 404) {
      redirect("/members");
    }
    redirect(`/members?buy=${encodeURIComponent(slug)}`);
  }

  const content = access.content;
  // A product with a page of its own (the app) opens there.
  if (content.href && content.href !== `/members/${slug}`) {
    redirect(content.href);
  }

  return (
    <div className={`${styles.main} ${styles.productMain}`}>
      <PageViewTracker />
      <MembersProductTracker productKey={slug} owned={true} />

      <Link href="/members" className={styles.back}>
        All products
      </Link>
      <h1>{content.productName}</h1>
      <p className={styles.pageSummary}>{content.summary}</p>

      {content.videos.length > 0 ? (
        <div className={styles.videos}>
          {content.videos.map((video, index) => (
            <section className={styles.video} key={`${index}-${video.title}`}>
              <div className={styles.videoHead}>
                {video.label ? (
                  <span className={styles.videoLabel}>{video.label}</span>
                ) : null}
                <h2 className={styles.videoTitle}>{video.title}</h2>
              </div>
              <MemberVideoFrame video={video} />
            </section>
          ))}
        </div>
      ) : null}

      {content.materials.length > 0 ? (
        <section className={styles.materials}>
          <h2>Companion Materials</h2>
          <ul>
            {content.materials.map((material, index) => (
              <li key={`${index}-${material.label}`}>
                <a
                  href={materialHref(slug, index, material)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {material.label}
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
