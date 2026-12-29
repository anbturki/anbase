import type { Metadata } from "next";
import Link from "next/link";
import { Header } from "@/components/layout/header";
import { appName, docsRoute } from "@/lib/shared";

export const metadata: Metadata = {
  title: `Page not found | ${appName}`,
  robots: { index: false },
};

export default function NotFound() {
  return (
    <>
      <Header />
      <main className="flex flex-1 flex-col items-center justify-center gap-4 px-4 text-center">
        <h1 className="text-4xl font-extrabold tracking-tight">
          Page not found
        </h1>
        <p className="text-soft">Check the address, or search with ⌘K.</p>
        <Link
          href={docsRoute}
          className="rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground"
        >
          Open the docs
        </Link>
      </main>
    </>
  );
}
