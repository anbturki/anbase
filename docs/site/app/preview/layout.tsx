import type { Metadata } from "next";

export const metadata: Metadata = { robots: { index: false } };

export default function Layout({ children }: LayoutProps<"/preview">) {
  return children;
}
