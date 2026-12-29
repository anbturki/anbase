"use client";
import { useDocsSearch } from "fumadocs-core/search/client";
import { staticClient } from "fumadocs-core/search/client/orama-static";
import {
  SearchDialog,
  SearchDialogClose,
  SearchDialogContent,
  SearchDialogHeader,
  SearchDialogIcon,
  SearchDialogInput,
  SearchDialogList,
  SearchDialogOverlay,
} from "fumadocs-ui/components/dialog/search";
import type { SharedProps } from "fumadocs-ui/contexts/search";
import { useEffect, useMemo, useRef } from "react";
import type { Entry } from "@/lib/packages";
import { QUERY, useQuery, writeQuery } from "@/lib/query";

type Props = SharedProps & { entries: SearchEntry[]; indexUrl: string };
export type SearchEntry = Pick<Entry, "name" | "text" | "href">;

/** Pages whose name or line holds every word typed. An empty search lists them all. */
function pagesNamed(text: string, entries: SearchEntry[]) {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  return entries
    .filter(({ name, text: line }) => {
      const searched = `${name} ${line}`.toLowerCase();
      return words.every((word) => searched.includes(word));
    })
    .map(({ name, text: line, href }) => ({
      type: "page" as const,
      id: `page:${href}`,
      content: name,
      breadcrumbs: [line],
      url: href,
    }));
}

/** The address holds the state: `?search=<text>` is open, no parameter is closed. */
export function SiteSearch({
  open,
  onOpenChange,
  dialogHandle,
  entries,
  indexUrl,
}: Props) {
  const text = useQuery(QUERY.search);
  const client = useMemo(() => staticClient({ from: indexUrl }), [indexUrl]);
  const { setSearch, query } = useDocsSearch({ client });
  const isOpen = text !== null;
  const leaving = useRef(false);

  useEffect(() => setSearch(text ?? ""), [text, setSearch]);

  // The provider's own state only reports that the shortcut was pressed.
  useEffect(() => {
    if (!open) return;
    onOpenChange(false);
    if (isOpen) writeQuery(QUERY.search, null, "replace");
    else writeQuery(QUERY.search, "", "push");
  }, [open, onOpenChange, isOpen]);

  // Choosing a result closes the dialog too, and the address then belongs to
  // the navigation: writing it here would cancel the move.
  function close(next: boolean) {
    if (next) return;
    queueMicrotask(() => {
      if (!leaving.current) writeQuery(QUERY.search, null, "replace");
      leaving.current = false;
    });
  }

  const found = query.data === "empty" ? [] : (query.data ?? []);
  const items = [...pagesNamed(text ?? "", entries), ...found];

  return (
    <SearchDialog
      open={isOpen}
      onOpenChange={close}
      dialogHandle={dialogHandle}
      search={text ?? ""}
      onSearchChange={(value) => writeQuery(QUERY.search, value, "replace")}
      onSelect={() => {
        leaving.current = true;
      }}
      isLoading={query.isLoading}
    >
      <SearchDialogOverlay />
      <SearchDialogContent>
        <SearchDialogHeader>
          <SearchDialogIcon />
          <SearchDialogInput />
          <SearchDialogClose />
        </SearchDialogHeader>
        <SearchDialogList items={items} />
      </SearchDialogContent>
    </SearchDialog>
  );
}
