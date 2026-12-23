"use client";

import { createContext, useCallback, useContext, useId } from "react";

interface BlockTables {
  content: string;
  tables: Map<string, number>;
}

export interface MarkdownTableRegistry {
  enterBlock: (block: number, content: string) => number;
  indexInBlock: (block: number, table: string) => number;
}

// Streamdown parses each block on its own, so no tree sees every table. Blocks
// render in document order: each records its tables and the next counts the
// ones before it. Writes are keyed by content and table id, so a repeated or
// skipped render gives the same numbers. The running totals are cached and
// only recomputed from the lowest block that changed, so entering blocks in
// order costs O(1) each instead of a walk over every block.
export function createTableRegistry(): MarkdownTableRegistry {
  const blocks: BlockTables[] = [];
  const tablesBefore: number[] = [0];
  let settled = 0;

  const changed = (block: number) => {
    settled = Math.min(settled, block);
  };

  const countBefore = (block: number): number => {
    let total = tablesBefore[settled] ?? 0;
    while (settled < block) {
      total += blocks[settled]?.tables.size ?? 0;
      settled += 1;
      tablesBefore[settled] = total;
    }
    return tablesBefore[block] ?? 0;
  };

  return {
    enterBlock(block, content) {
      const entry = blocks[block];
      if (entry?.content !== content) {
        if (entry?.tables.size) changed(block);
        blocks[block] = { content, tables: new Map() };
      }
      return countBefore(block);
    },
    indexInBlock(block, table) {
      const entry = blocks[block];
      if (entry === undefined) return 0;
      const known = entry.tables.get(table);
      if (known !== undefined) return known;
      const index = entry.tables.size;
      entry.tables.set(table, index);
      changed(block);
      return index;
    },
  };
}

export const MarkdownTableRegistryContext =
  createContext<MarkdownTableRegistry | null>(null);

const FIRST_TABLE = 1;
type TableNumbering = (table: string) => number;
const MarkdownTableNumberingContext = createContext<TableNumbering>(
  () => FIRST_TABLE,
);

export const MarkdownTableNumberingProvider =
  MarkdownTableNumberingContext.Provider;

export function useBlockTableNumbering(
  block: number,
  content: string,
): TableNumbering {
  const registry = useContext(MarkdownTableRegistryContext);
  if (registry === null) {
    throw new Error("MarkdownBlock must render inside Markdown");
  }
  const before = registry.enterBlock(block, content);
  return useCallback(
    (table) => before + registry.indexInBlock(block, table) + FIRST_TABLE,
    [registry, block, before],
  );
}

// 1-based in document order, per Markdown instance.
export function useTableNumber(): number {
  const table = useId();
  return useContext(MarkdownTableNumberingContext)(table);
}
