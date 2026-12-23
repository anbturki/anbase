import type { MarkdownManager } from "@tiptap/markdown";
import { anchoredPattern, mentionPatternStart } from "./markdown-mentions";
import { MENTION_NODE_NAME } from "./mention-node";
import type { MarkdownMentions } from "./types";

export type MarkedExtension = Parameters<
  MarkdownManager["instance"]["use"]
>[number];

export interface MentionConversion {
  mentions: MarkdownMentions;
  kinds?: readonly string[];
}

export interface ConversionSlot {
  current: MentionConversion | null;
}

function acceptsKind(conversion: MentionConversion, kind: string): boolean {
  return conversion.kinds === undefined || conversion.kinds.includes(kind);
}

// A marked extension rather than Tiptap's `markdownTokenizer`: Tiptap's wrapper
// hides the lexer, and the lexer's `inLink` state is what tells a link label
// (re-tokenized unescaped, so `\[user id="x"\]` reads as `[user id="x"]`) or
// the body of a raw `<a>` tag apart from real mention syntax.
export function mentionMarkedExtension(
  pattern: RegExp,
  slot: ConversionSlot,
): MarkedExtension {
  const anchored = anchoredPattern(pattern);
  const startChar = mentionPatternStart(pattern);
  return {
    extensions: [
      {
        name: MENTION_NODE_NAME,
        level: "inline",
        start: (src) => (slot.current === null ? -1 : src.indexOf(startChar)),
        tokenizer(src) {
          const conversion = slot.current;
          if (conversion === null || this.lexer.state.inLink) return undefined;
          const raw = anchored.exec(src)?.[0];
          if (raw === undefined) return undefined;
          const ref = conversion.mentions.read(raw);
          if (ref === undefined || !acceptsKind(conversion, ref.kind)) {
            return undefined;
          }
          return {
            type: MENTION_NODE_NAME,
            raw,
            attributes: { kind: ref.kind, id: ref.id },
          };
        },
      },
    ],
  };
}
