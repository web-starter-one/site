import type { Metadata } from "next";
import localFont from "next/font/local";
import { headers } from "next/headers";
import MetaPixel from "@/components/meta-pixel";
import { createClient } from "@/lib/supabase/server";
import { hashEmailForCapi } from "@/lib/meta/capi";
import { isMetaPixelAdvancedMatchingPath } from "@/lib/meta/config";
import { kitConfig } from "@/kit.config";
import "./globals.css";

// Self-hosted — next/font/local so production builds never fetch Google Fonts.
// Same CSS variables as before (--font-bricolage / --font-inter / --font-roboto).
const bricolageGrotesque = localFont({
  src: "./fonts/bricolage-grotesque-latin-wght-normal.woff2",
  variable: "--font-bricolage",
  weight: "200 800",
  display: "swap",
});

const inter = localFont({
  src: "./fonts/inter-latin-wght-normal.woff2",
  variable: "--font-inter",
  weight: "100 900",
  display: "swap",
});

// Loaded globally (next/font requires this) but only ever applied to
// the "Continue with Google" button — Google's branding spec requires
// Roboto Medium for that button's label specifically.
const roboto = localFont({
  src: "./fonts/roboto-latin-500-normal.woff2",
  variable: "--font-roboto",
  weight: "500",
  display: "swap",
});

export const metadata: Metadata = {
  title: kitConfig.siteName,
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const invokePath = (await headers()).get("x-invoke-path") ?? "";
  const pathname = invokePath.split("?")[0] || "";

  let hashedEmail: string | null = null;
  if (isMetaPixelAdvancedMatchingPath(pathname)) {
    const supabase = await createClient();
    const { data } = await supabase.auth.getUser();
    hashedEmail = hashEmailForCapi(data.user?.email);
  }

  return (
    <html
      lang="en"
      className={`${bricolageGrotesque.variable} ${inter.variable} ${roboto.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <MetaPixel hashedEmail={hashedEmail} />
        {children}
      </body>
    </html>
  );
}
