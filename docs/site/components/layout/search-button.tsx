"use client";
import { Search } from "lucide-react";
import { QUERY, writeQuery } from "@/lib/query";

export function SearchButton() {
  return (
    <button
      type="button"
      aria-label="Search the docs"
      onClick={() => writeQuery(QUERY.search, "", "push")}
      className="flex items-center gap-2 rounded-lg bg-tone p-2 text-sm md:px-3 md:py-1.5"
    >
      <Search size={15} aria-hidden="true" />
      <span className="hidden md:inline">Search</span>
      <kbd className="ml-4 hidden font-sans text-xs text-soft md:inline">
        ⌘K
      </kbd>
    </button>
  );
}
