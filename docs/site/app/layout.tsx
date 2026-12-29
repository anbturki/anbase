import "./global.css";
import type { Metadata } from "next";
import { Bricolage_Grotesque, Spline_Sans_Mono } from "next/font/google";
import Script from "next/script";
import { Providers } from "@/components/layout/providers";
import { ENTRIES } from "@/lib/packages";
import {
  appName,
  homeDescription,
  homeTitle,
  siteOrigin,
  withBasePath,
} from "@/lib/shared";

const sans = Bricolage_Grotesque({
  subsets: ["latin"],
  variable: "--font-bricolage",
});
const mono = Spline_Sans_Mono({
  subsets: ["latin"],
  variable: "--font-spline-mono",
});

export const metadata: Metadata = {
  metadataBase: new URL(siteOrigin),
  applicationName: appName,
  title: homeTitle,
  description: homeDescription,
};

export default function Layout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`h-full ${sans.variable} ${mono.variable}`}
      suppressHydrationWarning
    >
      <body className="flex min-h-full flex-col">
        <Providers
          entries={ENTRIES.map(({ name, text, href }) => ({
            name,
            text,
            href,
          }))}
          indexUrl={withBasePath("/api/search")}
        >
          {children}
        </Providers>
        <Script src={withBasePath("/visits.js")} />
      </body>
    </html>
  );
}
