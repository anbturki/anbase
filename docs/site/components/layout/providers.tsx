"use client";
import type { SharedProps } from "fumadocs-ui/contexts/search";
import { RootProvider } from "fumadocs-ui/provider/next";
import { type ReactNode, useState } from "react";
import { type SearchEntry, SiteSearch } from "./search-dialog";

export function Providers({
  entries,
  indexUrl,
  children,
}: {
  entries: SearchEntry[];
  indexUrl: string;
  children: ReactNode;
}) {
  const [Dialog] = useState(() => (props: SharedProps) => (
    <SiteSearch {...props} entries={entries} indexUrl={indexUrl} />
  ));
  return (
    <RootProvider search={{ SearchDialog: Dialog }}>{children}</RootProvider>
  );
}
