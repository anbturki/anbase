import type {
  JSONContent,
  MarkdownParseHelpers,
  MarkdownToken,
} from "@tiptap/core";
import { MarkdownManager } from "@tiptap/markdown";
import {
  BLOCK_KINDS,
  DEFAULT_BLOCK_EDITOR_OPTIONS,
  INLINE_MARKS,
} from "./constants";
import { createIsolatedMarked } from "./markdown-marked";
import { anchoredPattern, assertSafeMentionPattern } from "./markdown-mentions";
import { type LinkCollision, prepareForMarkdown } from "./markdown-render-doc";
import { withSafeRenderers } from "./markdown-render-extensions";
import {
  type ConversionSlot,
  type MentionConversion,
  mentionMarkedExtension,
} from "./markdown-tokenizer";
import {
  createMentionNode,
  MENTION_NODE_NAME,
  mentionAttributes,
} from "./mention-node";
import { NODE_TYPE } from "./node-types";
import { createSchemaExtensions } from "./schema";

type MarkdownManagerOptions = NonNullable<
  ConstructorParameters<typeof MarkdownManager>[0]
>;

interface MentionManager {
  manager: MarkdownManager;
  slot: ConversionSlot;
}

// One manager, and one private marked instance, per mention pattern; the slot
// carries the current call's read/write.
const managers = new Map<string, MentionManager>();

// Parsing and writing use every block and mark, then the document is
// narrowed to the configured schema, so a disabled kind degrades to text
// instead of being dropped by the parser.
const FULL_SCHEMA = {
  blocks: BLOCK_KINDS,
  marks: INLINE_MARKS,
  links: {
    protocols: DEFAULT_BLOCK_EDITOR_OPTIONS.linkProtocols,
    relativeLinks: DEFAULT_BLOCK_EDITOR_OPTIONS.relativeLinks,
    rel: DEFAULT_BLOCK_EDITOR_OPTIONS.linkRel,
    target: DEFAULT_BLOCK_EDITOR_OPTIONS.linkTarget,
    openOnClick: DEFAULT_BLOCK_EDITOR_OPTIONS.openLinksOnClick,
  },
};

function patternKeyOf(pattern: RegExp): string {
  return `${pattern.flags}/${pattern.source}`;
}

function parseMention(
  token: MarkdownToken,
  helpers: MarkdownParseHelpers,
): JSONContent {
  return helpers.createNode(MENTION_NODE_NAME, token.attributes);
}

function renderMention(slot: ConversionSlot, node: JSONContent): string {
  const { kind, id } = mentionAttributes(node.attrs);
  if (slot.current === null || kind === null || id === null) return "";
  return slot.current.mentions.write(kind, id);
}

function linkRun(run: JSONContent[]): JSONContent {
  return {
    type: NODE_TYPE.doc,
    content: [{ type: NODE_TYPE.paragraph, content: run }],
  };
}

class SafeMarkdownManager extends MarkdownManager {
  private readonly mentionAtStart: RegExp;

  constructor(options: MarkdownManagerOptions, pattern: RegExp) {
    super(options);
    this.mentionAtStart = anchoredPattern(pattern);
  }

  override serialize(doc: JSONContent): string {
    const collides: LinkCollision = (run) =>
      this.mentionAtStart.test(super.serialize(linkRun(run)).trimStart());
    return super.serialize(prepareForMarkdown(doc, collides));
  }
}

function createMentionManager(pattern: RegExp): MentionManager {
  const slot: ConversionSlot = { current: null };
  const mention = createMentionNode({}).extend({
    parseMarkdown: parseMention,
    renderMarkdown: (node: JSONContent) => renderMention(slot, node),
  });
  const extensions = [...createSchemaExtensions(FULL_SCHEMA), mention];
  const manager = new SafeMarkdownManager(
    {
      marked: createIsolatedMarked(),
      extensions: withSafeRenderers(extensions),
    },
    pattern,
  );
  manager.instance.use(mentionMarkedExtension(pattern, slot));
  return { manager, slot };
}

function managerFor(pattern: RegExp): MentionManager {
  const patternKey = patternKeyOf(pattern);
  const cached = managers.get(patternKey);
  if (cached) return cached;
  const created = createMentionManager(pattern);
  managers.set(patternKey, created);
  return created;
}

export function withMentions<T>(
  conversion: MentionConversion,
  run: (manager: MarkdownManager) => T,
): T {
  assertSafeMentionPattern(conversion.mentions.pattern);
  const { manager, slot } = managerFor(conversion.mentions.pattern);
  const previous = slot.current;
  slot.current = conversion;
  try {
    return run(manager);
  } finally {
    slot.current = previous;
  }
}
