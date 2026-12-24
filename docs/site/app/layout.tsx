import { RootProvider } from "fumadocs-ui/provider/next";
import "./global.css";
import type { Metadata } from "next";
import { Inter } from "next/font/google";
import Script from "next/script";
import {
  appName,
  homeDescription,
  homeTitle,
  siteOrigin,
  withBasePath,
} from "@/lib/shared";

const inter = Inter({
  subsets: ["latin"],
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
      className={`h-full ${inter.className}`}
      suppressHydrationWarning
    >
      <body className="flex min-h-full flex-col">
        <RootProvider
          search={{
            options: { type: "static", api: withBasePath("/api/search") },
          }}
        >
          {children}
        </RootProvider>
        <Script src={withBasePath("/visits.js")} />
      </body>
    </html>
  );
}
