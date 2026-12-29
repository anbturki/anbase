import { Bricolage_Grotesque, Spline_Sans_Mono } from "next/font/google";
import type { ReactNode } from "react";
import { Bar } from "@/components/preview/base";
import "./c.css";

const f = Bricolage_Grotesque({ subsets: ["latin"], variable: "--ff" });
const m = Spline_Sans_Mono({ subsets: ["latin"], variable: "--fm" });
export default function L({ children }: { children: ReactNode }) {
  return (
    <div className={`k c ${f.variable} ${m.variable}`}>
      <Bar
        dir="c"
        mark={
          <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="11" fill="var(--hue)" />
            <path
              d="M12 12 18 5"
              stroke="#fff"
              strokeWidth="3"
              strokeLinecap="round"
            />
          </svg>
        }
      />
      {children}
    </div>
  );
}
