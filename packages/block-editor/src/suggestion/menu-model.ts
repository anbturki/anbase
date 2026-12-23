import { SUGGESTION_TYPE } from "../constants";
import type { SuggestionMenuItem } from "./store";

export interface ItemRun {
  group: string | undefined;
  entries: { item: SuggestionMenuItem; index: number }[];
}

function groupOf(item: SuggestionMenuItem): string | undefined {
  return item.type === SUGGESTION_TYPE.slash ? item.item.group : undefined;
}

export function consecutiveGroups(
  items: readonly SuggestionMenuItem[],
): ItemRun[] {
  const runs: ItemRun[] = [];
  items.forEach((item, index) => {
    const group = groupOf(item);
    const last = runs.at(-1);
    if (last !== undefined && last.group === group) {
      last.entries.push({ item, index });
    } else {
      runs.push({ group, entries: [{ item, index }] });
    }
  });
  return runs;
}

export interface StatusLabels {
  loading: boolean;
  error: boolean;
  loadingLabel: string;
  emptyLabel: string;
  errorLabel: string;
}

export function statusLabel(status: StatusLabels): string {
  if (status.loading) return status.loadingLabel;
  if (status.error) return status.errorLabel;
  return status.emptyLabel;
}
