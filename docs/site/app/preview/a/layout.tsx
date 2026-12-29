import {
  Atkinson_Hyperlegible_Mono,
  Atkinson_Hyperlegible_Next,
} from "next/font/google";
import Link from "next/link";
import type { ReactNode } from "react";
import { SearchButton, ThemeToggle } from "@/components/preview/theme-toggle";
import "./a.css";

const fa = Atkinson_Hyperlegible_Next({ subsets: ["latin"], variable: "--fa" });
const fam = Atkinson_Hyperlegible_Mono({
  subsets: ["latin"],
  variable: "--fam",
});
export function Mark() {
  return (
    <svg
      width="26"
      height="26"
      viewBox="0 0 26 26"
      fill="none"
      strokeWidth="4.4"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M3 5h8l9 9v7" stroke="var(--l-frontend)" />
      <path d="M3 13h5l5 5v3" stroke="var(--l-foundation)" />
      <path d="M3 21h2" stroke="var(--l-data)" />
    </svg>
  );
}
export default function L({ children }: { children: ReactNode }) {
  return (
    <div className={`a ${fa.variable} ${fam.variable}`} data-density="compact">
      <header className="a-bar">
        <Link href="/preview/a/" className="a-logo">
          <Mark />
          anbase
        </Link>
        <Link href="/preview/a/docs/cache/">Docs</Link>
        <a href="https://github.com/anbturki/anbase">GitHub</a>
        <SearchButton className="a-search" />
        <ThemeToggle className="a-icon" />
      </header>
      {children}
    </div>
  );
}
