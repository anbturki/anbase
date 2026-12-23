import { RootProvider } from "fumadocs-ui/provider/next";
import "./global.css";
import type { Metadata } from "next";
import { Inter } from "next/font/google";
import {
  appDescription,
  appName,
  siteOrigin,
  withBasePath,
} from "@/lib/shared";

const inter = Inter({
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL(siteOrigin),
  title: { default: `${appName} docs`, template: `%s | ${appName}` },
  description: appDescription,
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
      </body>
    </html>
  );
}
