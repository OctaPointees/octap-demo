import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";

import { InspectorSlot } from "@/components/layout/slots";
import { SiteHeader } from "@/components/layout/site-header";
import { Providers } from "@/components/providers";
import { getPublicOctapEnv } from "@/lib/env";

import "./globals.css";

const geistSans = Geist({
  variable: "--font-sans",
  subsets: ["latin", "vietnamese"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Thread & Co. | OctaP store demo",
  description: "A demo clothing store that earns and redeems OctaP loyalty points.",
};

/**
 * Root layout. Stable slots (see `@/components/layout/slots`):
 * - header balance chip + account controls: inside <SiteHeader /> (OCT-385)
 * - Inspector drawer: <InspectorSlot /> at the end of <body> (OCT-386)
 * Client providers (auth context) go in <Providers /> (OCT-385).
 */
// Rendered per request, so the OctaP organization ID and Core URL are read at run time
// (`getPublicOctapEnv`): changing them in Cloudflare needs no rebuild.
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <Providers octap={getPublicOctapEnv()}>
          <SiteHeader />
          <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">{children}</main>
          <footer className="bg-ink text-white/70">
            <div className="mx-auto flex w-full max-w-6xl flex-col gap-1 px-4 py-8 text-xs sm:flex-row sm:justify-between sm:px-6">
              <span className="font-heading text-sm font-extrabold tracking-tight text-white uppercase">
                Thread &amp; Co.
              </span>
              <span>A fictional store that demonstrates the OctaP loyalty API.</span>
            </div>
          </footer>
          <InspectorSlot />
        </Providers>
      </body>
    </html>
  );
}
