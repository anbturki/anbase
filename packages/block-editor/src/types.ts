import type { Editor, JSONContent, Range } from "@tiptap/core";
import type { ReactNode } from "react";
import type { MentionState } from "./constants";

export type EditorDocument = JSONContent;

export interface MentionItem {
  id: string;
  label: string;
  description?: string;
  icon?: ReactNode;
}

export interface MentionSearchContext {
  signal: AbortSignal;
}

export interface MentionSource {
  kind: string;
  trigger: string;
  search: (
    query: string,
    context: MentionSearchContext,
  ) => readonly MentionItem[] | Promise<readonly MentionItem[]>;
  resolve?: (id: string) => Pick<MentionItem, "label"> | undefined;
  ready?: boolean;
  minQueryLength?: number;
  debounceMs?: number;
  /** Merged onto this kind's chips after the editor's `mentionClassName`. */
  className?: string;
}

export interface MentionRef {
  kind: string;
  id: string;
}

export interface MarkdownMentions {
  pattern: RegExp;
  write: (kind: string, id: string) => string;
  read: (token: string) => MentionRef | undefined;
}

export interface SlashCommandContext {
  editor: Editor;
  range: Range;
}

export interface SlashItem {
  id: string;
  label: string;
  description?: string;
  keywords?: readonly string[];
  group?: string;
  icon?: ReactNode;
  run: (context: SlashCommandContext) => void;
}

export interface MentionRenderProps extends MentionRef {
  label: string | undefined;
  state: MentionState;
  trigger: string;
}

export type MentionClassName = string | ((props: MentionRenderProps) => string);
