import type { NodeViewRenderer } from "@tiptap/core";
import {
  Mention,
  type MentionNodeAttrs,
  type MentionOptions,
} from "@tiptap/extension-mention";
import { AUTO_DIRECTION } from "./constants";
import { stringAttr } from "./normalize-read";
import type { MentionItem, MentionSource } from "./types";

export const MENTION_NODE_NAME = "mention";
// With no live source and no stored trigger there is nothing to show; a
// guessed "@" would label a "#" reference as the wrong kind.
const NO_TRIGGER = "";
const KIND_ATTRIBUTE = "data-kind";

export interface MentionAttributes {
  id: string | null;
  label: string | null;
  kind: string | null;
}

export type MentionInsert = MentionNodeAttrs & { kind: string };

export type MentionNodeOptions = MentionOptions<MentionItem, MentionInsert>;

export interface MentionNodeConfig {
  suggestions?: MentionNodeOptions["suggestions"];
  nodeView?: NodeViewRenderer;
  acceptsPastedKind?: (kind: string) => boolean;
}

export function mentionTrigger(
  attrs: Record<string, unknown> | undefined,
  source?: Pick<MentionSource, "trigger">,
): string {
  return (
    source?.trigger ?? stringAttr(attrs, "mentionSuggestionChar") ?? NO_TRIGGER
  );
}

export function mentionAttributes(
  attrs: Record<string, unknown> | undefined,
): MentionAttributes {
  return {
    id: stringAttr(attrs, "id"),
    label: stringAttr(attrs, "label"),
    kind: stringAttr(attrs, "kind"),
  };
}

export function createMentionNode(config: MentionNodeConfig) {
  const { nodeView } = config;
  return Mention.extend<MentionNodeOptions>({
    addAttributes() {
      return {
        ...this.parent?.(),
        kind: {
          default: null,
          parseHTML: (element: HTMLElement) =>
            element.getAttribute(KIND_ATTRIBUTE),
          renderHTML: (attributes: Record<string, unknown>) => {
            const kind = stringAttr(attributes, "kind");
            return kind === null ? {} : { [KIND_ATTRIBUTE]: kind };
          },
        },
      };
    },
    // Pasted HTML becomes a mention only for a kind the editor has a source
    // for; anything else (no kind, a made-up kind) stays text, so a crafted
    // clipboard cannot plant a reference Markdown cannot write.
    parseHTML() {
      const accepts = config.acceptsPastedKind;
      if (accepts === undefined) return [];
      return [
        {
          tag: `span[data-type="${MENTION_NODE_NAME}"][${KIND_ATTRIBUTE}]`,
          getAttrs: (element: HTMLElement) =>
            accepts(element.getAttribute(KIND_ATTRIBUTE) ?? "") ? null : false,
        },
      ];
    },
    addNodeView: nodeView ? () => nodeView : undefined,
    markdownTokenName: MENTION_NODE_NAME,
  }).configure({
    suggestions: config.suggestions ?? [],
    // Copied HTML is isolated like the chip, so the trigger stays first.
    HTMLAttributes: { dir: AUTO_DIRECTION },
  });
}
