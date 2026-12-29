"use client";
import { type ReactNode, useState } from "react";
import { CopyButton } from "@/components/code/copy-button";
import { cn } from "@/lib/cn";

export function CodeFrame({
  title,
  code,
  lines,
  tall,
  children,
}: {
  title?: string;
  code: string;
  lines: number;
  tall: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const folded = tall && !open;

  return (
    <div className="not-prose my-4 overflow-hidden rounded-block bg-panel text-[13px]">
      {title ? (
        <p className="bg-bar px-4 py-2 font-semibold text-soft">{title}</p>
      ) : null}
      <div className="relative">
        <div
          inert={folded}
          className={cn(
            "overflow-x-auto px-4 py-3 font-mono leading-[1.65] [&_code]:grid [&_code]:pr-8",
            folded && "h-56 overflow-hidden",
          )}
        >
          {children}
        </div>
        <CopyButton
          text={code}
          className="absolute top-1.5 right-1.5 bg-panel text-soft hover:text-ink"
        />
      </div>
      {tall ? (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="w-full bg-bar px-4 py-2 text-left font-semibold text-link"
        >
          {open ? "Show less" : `Show all ${lines} lines`}
        </button>
      ) : null}
    </div>
  );
}
