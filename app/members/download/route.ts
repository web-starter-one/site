import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { PRODUCT_CONTENT } from "@/lib/members/product-content";
import { requireProductOwnership } from "@/lib/members/require-product-ownership";

// KIT-028 (J55): the members-only door to a product's files.
//
// A product's companion materials can be files kept in the site's
// `downloads` folder (lib/members/product-content.ts names them). They are
// not public: this route opens one only for a signed-in member who owns
// the product, or the admin account. The request names the product and the
// material's place in its list, never a file path.
//
// next.config.ts ships the `downloads` folder with this route.

export const dynamic = "force-dynamic";

const CONTENT_TYPES: Record<string, string> = {
  ".pdf": "application/pdf",
  ".zip": "application/zip",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".mp3": "audio/mpeg",
  ".csv": "text/csv; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".docx":
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

function notFound(): Response {
  return new Response(null, { status: 404 });
}

/** A header-safe file name, plus the full name for browsers that read it. */
function contentDisposition(name: string, inline: boolean): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `${inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const slug = url.searchParams.get("product") ?? "";
  const indexParam = url.searchParams.get("file") ?? "";
  if (!/^\d{1,3}$/.test(indexParam)) return notFound();

  const material = PRODUCT_CONTENT[slug]?.materials[Number(indexParam)];
  if (!material || !("file" in material)) return notFound();

  const access = await requireProductOwnership(slug);
  if (!access.ok) {
    if (access.status === 401) {
      const login = new URL("/login", url.origin);
      login.searchParams.set("next", `${url.pathname}${url.search}`);
      return Response.redirect(login, 302);
    }
    return notFound();
  }

  // Only a plain file name inside the downloads folder.
  const name = path.basename(material.file);
  if (!name || name !== material.file || name.startsWith(".")) return notFound();
  const fullPath = path.join(process.cwd(), "downloads", name);

  let size: number;
  try {
    const info = await stat(fullPath);
    if (!info.isFile()) return notFound();
    size = info.size;
  } catch {
    return notFound();
  }

  const extension = path.extname(name).toLowerCase();
  const type = CONTENT_TYPES[extension] ?? "application/octet-stream";
  const body = Readable.toWeb(createReadStream(fullPath)) as ReadableStream<Uint8Array>;

  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": type,
      "Content-Length": String(size),
      "Content-Disposition": contentDisposition(
        material.filename?.trim() || name,
        extension === ".pdf"
      ),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
