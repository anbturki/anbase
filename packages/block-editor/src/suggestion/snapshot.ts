import type { SUGGESTION_TYPE, SuggestionType } from "../constants";
import type { MentionItem, SlashItem } from "../types";

export type SuggestionMenuItem =
  | { type: typeof SUGGESTION_TYPE.slash; item: SlashItem }
  | { type: typeof SUGGESTION_TYPE.mention; kind: string; item: MentionItem };

export interface SuggestionSnapshot {
  open: boolean;
  owner: string | null;
  type: SuggestionType | null;
  kind: string | null;
  query: string;
  items: readonly SuggestionMenuItem[];
  loading: boolean;
  error: boolean;
  activeIndex: number;
  container: HTMLElement | null;
}

export interface SuggestionSession {
  owner: string;
  type: SuggestionType;
  kind: string | null;
  container: HTMLElement;
  choose: (item: SuggestionMenuItem) => void;
}

export const CLOSED_SUGGESTION: SuggestionSnapshot = {
  open: false,
  owner: null,
  type: null,
  kind: null,
  query: "",
  items: [],
  loading: false,
  error: false,
  activeIndex: 0,
  container: null,
};
