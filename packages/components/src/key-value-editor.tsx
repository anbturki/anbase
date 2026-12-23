"use client";

import { Plus, X } from "lucide-react";
import { useId, useRef } from "react";
import { Button } from "./button";
import { Input } from "./input";

export interface KeyValueEntry {
  key: string;
  value: string;
}

export interface KeyValueEditorProps {
  entries: KeyValueEntry[] | undefined;
  onChange: (next: KeyValueEntry[]) => void;
  keyPlaceholder?: string;
  valuePlaceholder?: string;
  addLabel?: string;
  maxEntries?: number;
  /** Masks every value input. Keys stay visible. */
  secret?: boolean;
  /** Names a row for assistive tech: its key input, value input and remove button read `"<label> key"`, `"<label> value"` and `"Remove <label>"`. */
  rowAriaLabel?: (row: KeyValueEntry, index: number) => string;
}

const defaultRowLabel = (_row: KeyValueEntry, index: number) =>
  `Entry ${index + 1}`;

/**
 * Inline key/value list editor for metadata, HTTP headers, and similar
 * open-ended maps. UI-only; the caller owns and persists the list.
 *
 * Stable row keys come from a ref-backed counter rather than the array
 * index or the entry itself - an entry has no id field, and an empty key
 * (common mid-edit) makes index-as-key unsafe once a row is removed.
 */
export function KeyValueEditor({
  entries: entriesProp,
  onChange,
  keyPlaceholder = "Key",
  valuePlaceholder = "Value",
  addLabel = "Add entry",
  maxEntries = 40,
  secret = false,
  rowAriaLabel,
}: KeyValueEditorProps) {
  const entries = entriesProp ?? [];
  const idPrefix = useId();
  const counter = useRef(0);
  const idsRef = useRef<string[]>([]);

  while (idsRef.current.length < entries.length) {
    idsRef.current.push(`${idPrefix}-${counter.current++}`);
  }
  if (idsRef.current.length > entries.length) {
    idsRef.current = idsRef.current.slice(0, entries.length);
  }

  const update = (index: number, patch: Partial<KeyValueEntry>) => {
    onChange(
      entries.map((entry, i) => (i === index ? { ...entry, ...patch } : entry)),
    );
  };

  const remove = (index: number) => {
    idsRef.current = idsRef.current.filter((_, i) => i !== index);
    onChange(entries.filter((_, i) => i !== index));
  };

  const add = () => {
    if (entries.length >= maxEntries) return;
    onChange([...entries, { key: "", value: "" }]);
  };

  return (
    <div className="flex flex-col gap-2">
      {entries.length === 0 ? (
        <p className="text-muted-foreground text-xs">No entries yet.</p>
      ) : null}
      {entries.map((entry, index) => {
        const label = (rowAriaLabel ?? defaultRowLabel)(entry, index);
        // Unlabelled rows keep the pre-existing "Remove entry" name that consumer tests query by.
        const removeLabel = rowAriaLabel ? `Remove ${label}` : "Remove entry";
        return (
          <div key={idsRef.current[index]} className="flex items-center gap-2">
            <Input
              className="h-8 flex-1 text-xs"
              placeholder={keyPlaceholder}
              aria-label={`${label} key`}
              autoComplete={secret ? "off" : undefined}
              value={entry.key}
              onChange={(e) => update(index, { key: e.target.value })}
            />
            <Input
              className="h-8 flex-1 text-xs"
              placeholder={valuePlaceholder}
              aria-label={`${label} value`}
              type={secret ? "password" : undefined}
              // Browsers ignore autocomplete="off" on password inputs and would autofill a saved login.
              autoComplete={secret ? "new-password" : undefined}
              value={entry.value}
              onChange={(e) => update(index, { value: e.target.value })}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-7 shrink-0 text-muted-foreground hover:text-destructive"
              onClick={() => remove(index)}
              aria-label={removeLabel}
            >
              <X className="size-3.5" />
            </Button>
          </div>
        );
      })}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-7 w-fit gap-1 px-2 text-xs"
        onClick={add}
        disabled={entries.length >= maxEntries}
      >
        <Plus className="size-3" />
        {addLabel}
      </Button>
    </div>
  );
}
