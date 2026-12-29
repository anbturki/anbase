import { Gabarito, Martian_Mono } from "next/font/google";
import type { ReactNode } from "react";
import { Bar } from "@/components/preview/base";
import "./b.css";

const f = Gabarito({ subsets: ["latin"], variable: "--ff" });
const m = Martian_Mono({ subsets: ["latin"], variable: "--fm" });
export default function L({ children }: { children: ReactNode }) {
  return (
    <div className={`k b ${f.variable} ${m.variable}`} data-density="compact">
      <Bar
        dir="b"
        mark={
          <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
            <path
              d="M3 3h20v20H3z"
              fill="none"
              stroke="var(--plastic)"
              strokeWidth="4"
              strokeLinejoin="round"
            />
            <circle cx="13" cy="14" r="5" fill="var(--plastic)" />
            <path d="M13 3v8" stroke="var(--plastic)" strokeWidth="3" />
          </svg>
        }
      />
      {children}
    </div>
  );
}
