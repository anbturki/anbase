"use client";
import { useSearchParams } from "next/navigation";

/** Every query parameter the site reads or writes. */
export const QUERY = {
  search: "search",
  menu: "menu",
  packages: "packages",
} as const;
export type QueryName = (typeof QUERY)[keyof typeof QUERY];

const HISTORY_MODES = ["push", "replace"] as const;
type HistoryMode = (typeof HISTORY_MODES)[number];

/** Sets one parameter, or removes it with `null`, and keeps the others. */
export function writeQuery(
  name: QueryName,
  value: string | null,
  mode: HistoryMode,
) {
  const url = new URL(window.location.href);
  if (value === null) url.searchParams.delete(name);
  else url.searchParams.set(name, value);
  if (mode === "push") window.history.pushState(null, "", url);
  else window.history.replaceState(null, "", url);
}

/** The parameter's value, or `null` when it is absent. Needs a Suspense parent. */
export function useQuery(name: QueryName): string | null {
  return useSearchParams().get(name);
}
