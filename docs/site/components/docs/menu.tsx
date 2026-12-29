"use client";
import {
  SheetContent,
  SheetHeader,
  SheetRoot,
  SheetTitle,
} from "@anbase/components";
import { Menu } from "lucide-react";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { QUERY, useQuery, writeQuery } from "@/lib/query";

export function MenuButton() {
  return (
    <button
      type="button"
      onClick={() => writeQuery(QUERY.menu, "", "push")}
      className="flex w-full items-center gap-2 rounded-lg bg-tone px-3 py-2 text-sm font-semibold"
    >
      <Menu size={16} aria-hidden="true" /> All pages
    </button>
  );
}

/** The docs navigation on a phone, open while the address has `?menu`. */
export function MenuSheet({ children }: { children: ReactNode }) {
  const open = useQuery(QUERY.menu) !== null;
  const path = usePathname();
  return (
    <SheetRoot
      key={path}
      open={open}
      onOpenChange={(next) => !next && writeQuery(QUERY.menu, null, "replace")}
    >
      <SheetContent side="left" aria-describedby={undefined}>
        <SheetHeader>
          <SheetTitle>All pages</SheetTitle>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-6">
          {children}
        </div>
      </SheetContent>
    </SheetRoot>
  );
}
