import { kitConfig } from "@/kit.config";
import { isCurrentUserAdmin } from "@/lib/admin/guard";

/**
 * KIT-025: whether a selling page may show. It may when selling is on, and
 * also when the admin asks for a look at the template with ?preview=1
 * while selling is off. Everyone else is sent to the front by the page.
 */
export async function sellingPageMayShow(
  params: Record<string, string | string[] | undefined> | undefined
): Promise<boolean> {
  if (kitConfig.selling) return true;
  return params?.preview === "1" && (await isCurrentUserAdmin());
}
