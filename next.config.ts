import type { NextConfig } from "next";

function supabaseImageHost(): string | null {
  const raw = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.hostname || null;
  } catch {
    return null;
  }
}

const supabaseHost = supabaseImageHost();

const nextConfig: NextConfig = {
  // KIT-028: a product's files are kept in the `downloads` folder and
  // opened for members only by app/members/download/route.ts, so the
  // folder has to ship with that route.
  outputFileTracingIncludes: {
    "/members/download": ["./downloads/**/*"],
  },
  images: {
    remotePatterns: [
      // Stripe hosts product images (product.images[]) on files.stripe.com
      // when a product's image was uploaded directly in Stripe.
      {
        protocol: "https",
        hostname: "files.stripe.com",
      },
      // Our own product images live in Supabase Storage's public bucket
      // (product-images) — that URL is what's set on the Stripe product's
      // images[] and synced into products.image_url.
      ...(supabaseHost
        ? [
            {
              protocol: "https" as const,
              hostname: supabaseHost,
              pathname: "/storage/v1/object/public/**",
            },
          ]
        : []),
    ],
  },
};

export default nextConfig;
