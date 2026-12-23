import { REGISTRY_DEPENDENCY_SPECS, spec } from "../dependency-specs";
import type { RegistryItem } from "../types";

const CONTENT = `"use client";

import {
  Button,
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverTrigger,
} from "@anbase/components";
import { cn } from "@anbase/ui";
import { Command as CommandPrimitive } from "cmdk";
import { Check, ChevronsUpDown, X } from "lucide-react";
import type { KeyboardEvent, ReactNode } from "react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandInput,
  CommandList,
} from "./command";

export interface ComboboxOption<TValue extends string = string> {
  value: TValue;
  label: string;
  leading?: ReactNode;
  trailing?: ReactNode;
  description?: string;
  /** Extra terms cmdk fuzzy-matches against, beyond \`label\`. */
  keywords?: readonly string[];
  disabled?: boolean;
}

export interface ComboboxOptionGroup<TValue extends string = string> {
  label: string;
  options: ReadonlyArray<ComboboxOption<TValue>>;
}

type ComboboxSource<TValue extends string> =
  | {
      options: ReadonlyArray<ComboboxOption<TValue>>;
      groups?: never;
      loadOptions?: never;
    }
  | {
      groups: ReadonlyArray<ComboboxOptionGroup<TValue>>;
      options?: never;
      loadOptions?: never;
    }
  | {
      /** Called with the current search text - debounced internally. */
      loadOptions: (
        query: string,
      ) => Promise<ReadonlyArray<ComboboxOption<TValue>>>;
      options?: never;
      groups?: never;
    };

const LOAD_OPTIONS_DEBOUNCE_MS = 200;

function useLoadedOptions<TValue extends string>(
  loadOptions: ((query: string) => Promise<ReadonlyArray<ComboboxOption<TValue>>>) | undefined,
  search: string,
) {
  const [options, setOptions] = useState<ReadonlyArray<ComboboxOption<TValue>>>([]);
  const [loading, setLoading] = useState(false);
  const requestId = useRef(0);

  useEffect(() => {
    if (!loadOptions) return;
    const id = ++requestId.current;
    setLoading(true);
    const timer = setTimeout(() => {
      loadOptions(search)
        .then((next) => {
          if (requestId.current === id) setOptions(next);
        })
        .finally(() => {
          if (requestId.current === id) setLoading(false);
        });
    }, LOAD_OPTIONS_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [loadOptions, search]);

  return { options, loading };
}

interface ComboboxItemRowProps<TValue extends string> {
  option: ComboboxOption<TValue>;
  isSelected: boolean;
  onSelect: (value: TValue) => void;
}

function ComboboxItemRow<TValue extends string>({
  option,
  isSelected,
  onSelect,
}: ComboboxItemRowProps<TValue>) {
  return (
    <CommandItem
      value={option.value}
      keywords={[option.label, ...(option.keywords ?? [])]}
      disabled={option.disabled}
      onSelect={() => onSelect(option.value)}
    >
      {option.leading && <span className="mr-2 shrink-0">{option.leading}</span>}
      <span className="min-w-0 flex-1">
        <span className="block truncate">{option.label}</span>
        {option.description && (
          <span className="block truncate text-xs text-muted-foreground">
            {option.description}
          </span>
        )}
      </span>
      {option.trailing && (
        <span className="ml-2 hidden text-xs text-muted-foreground sm:inline">
          {option.trailing}
        </span>
      )}
      <Check
        className={cn("ml-2 size-4 shrink-0", isSelected ? "opacity-100" : "opacity-0")}
      />
    </CommandItem>
  );
}

export type ComboboxProps<TValue extends string> = ComboboxSource<TValue> & {
  value: TValue;
  onChange: (next: TValue) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyLabel?: string;
  disabled?: boolean;
  className?: string;
  contentClassName?: string;
  renderTrigger?: (selected: ComboboxOption<TValue> | undefined) => ReactNode;
};

/** Single-select searchable combobox on Command + Popover. Pass \`options\` for a
 *  flat list, \`groups\` for category sections, or \`loadOptions\` for a
 *  server-searched list - exactly one of the three. */
export function Combobox<TValue extends string>({
  value,
  onChange,
  options,
  groups,
  loadOptions,
  placeholder = "Select",
  searchPlaceholder = "Search...",
  emptyLabel = "No matches.",
  disabled,
  className,
  contentClassName,
  renderTrigger,
}: ComboboxProps<TValue>) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const labelId = useId();
  const { options: loaded, loading } = useLoadedOptions(loadOptions, search);

  const allOptions: ReadonlyArray<ComboboxOption<TValue>> = options
    ? options
    : loadOptions
      ? loaded
      : (groups ?? []).flatMap((group) => group.options);
  const selected = allOptions.find((option) => option.value === value);

  function handleSelect(next: TValue) {
    onChange(next);
    setOpen(false);
  }

  function defaultTrigger() {
    if (!selected) {
      return <span className="text-muted-foreground">{placeholder}</span>;
    }
    return (
      <span className="flex min-w-0 items-center gap-2">
        {selected.leading}
        <span className="truncate text-sm">{selected.label}</span>
        {selected.trailing && (
          <span className="hidden text-xs text-muted-foreground sm:inline">
            · {selected.trailing}
          </span>
        )}
      </span>
    );
  }

  return (
    <Popover modal open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-labelledby={labelId}
          disabled={disabled}
          className={cn("w-full justify-between font-normal shadow-none", className)}
        >
          {renderTrigger ? renderTrigger(selected) : defaultTrigger()}
          <ChevronsUpDown className="size-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className={cn(
          "w-(--radix-popover-trigger-width) max-h-[min(20rem,var(--radix-popover-content-available-height))] p-0",
          contentClassName,
        )}
        side="bottom"
        align="start"
        sideOffset={4}
        avoidCollisions={false}
        collisionPadding={8}
      >
        <Command shouldFilter={!loadOptions}>
          <CommandInput
            placeholder={searchPlaceholder}
            value={search}
            onValueChange={setSearch}
          />
          <CommandList className="overscroll-contain">
            {!loading && <CommandEmpty>{emptyLabel}</CommandEmpty>}
            {groups
              ? groups
                  .filter((group) => group.options.length > 0)
                  .map((group) => (
                    <CommandGroup key={group.label} heading={group.label}>
                      {group.options.map((option) => (
                        <ComboboxItemRow
                          key={option.value}
                          option={option}
                          isSelected={option.value === value}
                          onSelect={handleSelect}
                        />
                      ))}
                    </CommandGroup>
                  ))
              : allOptions.map((option) => (
                  <ComboboxItemRow
                    key={option.value}
                    option={option}
                    isSelected={option.value === value}
                    onSelect={handleSelect}
                  />
                ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

export type MultiSelectProps<TValue extends string> = ComboboxSource<TValue> & {
  value: readonly TValue[];
  onChange: (next: TValue[]) => void;
  placeholder?: string;
  emptyLabel?: string;
  disabled?: boolean;
  maxItems?: number;
  /** Wrap chips onto multiple rows (default) or keep them on one scrolling row. */
  wrap?: boolean;
  className?: string;
  /** Allow adding a typed value that isn't in the option list (suggest-or-create). */
  allowCreate?: boolean;
  isValidNewValue?: (raw: string) => boolean;
  normalizeNewValue?: (raw: string) => TValue;
  createLabel?: (raw: string) => string;
};

/** Multi-select with inline chips in the trigger. Backspace on an empty
 *  search input removes the last chip. Groups aren't supported here - flat
 *  \`options\` or \`loadOptions\` only. */
export function MultiSelect<TValue extends string>({
  value,
  onChange,
  options,
  loadOptions,
  placeholder = "Add",
  emptyLabel = "No matches.",
  disabled,
  maxItems,
  wrap = true,
  className,
  allowCreate = false,
  isValidNewValue,
  normalizeNewValue,
  createLabel,
}: MultiSelectProps<TValue>) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const { options: loaded, loading } = useLoadedOptions(loadOptions, search);

  const flatOptions: ReadonlyArray<ComboboxOption<TValue>> = options ?? loaded;
  const valueSet = new Set(value);
  const atLimit = maxItems !== undefined && value.length >= maxItems;

  const selectedOptions = value
    .map((v) => flatOptions.find((option) => option.value === v))
    .filter((option): option is ComboboxOption<TValue> => Boolean(option));

  const pickable = flatOptions.filter((option) => !valueSet.has(option.value));

  const remove = useCallback(
    (removed: TValue) => {
      onChange(value.filter((v) => v !== removed));
    },
    [onChange, value],
  );

  function add(added: TValue) {
    if (atLimit || valueSet.has(added)) return;
    onChange([...value, added]);
    setSearch("");
    inputRef.current?.focus();
  }

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => {
      if (disabled) return;
      const input = event.currentTarget;
      if (
        (event.key === "Backspace" || event.key === "Delete") &&
        input.value === "" &&
        value.length > 0
      ) {
        event.preventDefault();
        remove(value[value.length - 1]);
      } else if (event.key === "Escape") {
        input.blur();
      }
    },
    [disabled, remove, value],
  );

  const trimmed = search.trim();
  const newValue: TValue | null = trimmed
    ? (normalizeNewValue?.(trimmed) ?? (trimmed as TValue))
    : null;
  const canCreate =
    allowCreate &&
    newValue !== null &&
    (!isValidNewValue || isValidNewValue(trimmed)) &&
    !valueSet.has(newValue) &&
    !flatOptions.some((option) => option.value === newValue);

  const popoverOpen = open && (pickable.length > 0 || canCreate || loading);
  const inputPlaceholder = atLimit || selectedOptions.length > 0 ? "" : placeholder;

  return (
    <CommandPrimitive className="overflow-visible bg-transparent">
      <Popover modal open={popoverOpen} onOpenChange={setOpen}>
        <PopoverAnchor asChild>
          {/* biome-ignore lint/a11y/noLabelWithoutControl: implicit association via the nested CommandPrimitive.Input */}
          <label
            className={cn(
              "flex min-h-9 w-full items-center gap-1 rounded-md border-input bg-(--input-bg) border-(length:--border-width) px-2 py-1 text-sm shadow-xs transition-[color,box-shadow] focus-within:border-ring focus-within:ring-(length:--ring-width) focus-within:ring-ring/50",
              wrap ? "flex-wrap" : "flex-nowrap overflow-x-auto",
              disabled && "cursor-not-allowed opacity-50",
              className,
            )}
          >
            {selectedOptions.map((option) => (
              <span
                key={option.value}
                className="inline-flex shrink-0 items-center gap-1 rounded bg-secondary py-0.5 pr-0.5 pl-1.5 text-xs"
              >
                {option.leading}
                <span>{option.label}</span>
                <button
                  type="button"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={(event) => {
                    event.stopPropagation();
                    remove(option.value);
                  }}
                  className="grid size-4 place-items-center rounded text-muted-foreground hover:bg-background hover:text-destructive"
                  aria-label={\`Remove \${option.label}\`}
                >
                  <X className="size-3" />
                </button>
              </span>
            ))}
            <CommandPrimitive.Input
              ref={inputRef}
              value={search}
              onValueChange={setSearch}
              onKeyDown={handleKeyDown}
              onFocus={() => setOpen(true)}
              onBlur={() => setOpen(false)}
              disabled={disabled || atLimit}
              placeholder={inputPlaceholder}
              className="min-w-[80px] flex-1 bg-transparent outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
            />
            <ChevronsUpDown className="size-4 shrink-0 opacity-50" />
          </label>
        </PopoverAnchor>
        <PopoverContent
          className="w-(--radix-popover-trigger-width) max-h-[min(20rem,var(--radix-popover-content-available-height))] p-0"
          side="bottom"
          align="start"
          sideOffset={4}
          avoidCollisions={false}
          collisionPadding={8}
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => event.preventDefault()}
        >
          <CommandList className="overscroll-contain">
            {!loading && <CommandEmpty>{emptyLabel}</CommandEmpty>}
            {pickable.map((option) => (
              <CommandItem
                key={option.value}
                value={option.value}
                keywords={[option.label, ...(option.keywords ?? [])]}
                disabled={option.disabled || atLimit}
                onMouseDown={(event) => event.preventDefault()}
                onSelect={() => add(option.value)}
              >
                {option.leading && <span className="mr-2 shrink-0">{option.leading}</span>}
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{option.label}</span>
                  {option.description && (
                    <span className="block truncate text-xs text-muted-foreground">
                      {option.description}
                    </span>
                  )}
                </span>
                {option.trailing && (
                  <span className="ml-2 hidden text-xs text-muted-foreground sm:inline">
                    {option.trailing}
                  </span>
                )}
              </CommandItem>
            ))}
            {canCreate && newValue !== null && (
              <CommandItem
                key="__create__"
                value={\`create-\${trimmed}\`}
                keywords={[trimmed]}
                onMouseDown={(event) => event.preventDefault()}
                onSelect={() => add(newValue)}
              >
                {createLabel ? createLabel(trimmed) : \`Add "\${trimmed}"\`}
              </CommandItem>
            )}
          </CommandList>
        </PopoverContent>
      </Popover>
    </CommandPrimitive>
  );
}
`;

const comboboxItem: RegistryItem = {
  id: "combobox",
  name: "Combobox / MultiSelect",
  description:
    "Searchable single-select (Combobox) and multi-select-with-chips (MultiSelect) entity pickers on cmdk + Popover, with a flat/grouped/async options source.",
  dependencies: [spec(REGISTRY_DEPENDENCY_SPECS.cmdk)],
  requires: ["command"],
  files: [{ target: "src/components/ui/combobox.tsx", content: CONTENT }],
};

export default comboboxItem;
