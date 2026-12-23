import {
  type AnyExtension,
  flattenExtensions,
  getExtensionField,
  type JSONContent,
  type MarkdownRendererHelpers,
  type MarkdownTokenizer,
  Node,
  type RenderContext,
} from "@tiptap/core";
import { INLINE_MARK } from "./constants";
import { codeSpan, fencedCode, markdownLink } from "./markdown-render";
import { escapeBlockStarts, escapeHeadingText } from "./markdown-render-lines";
import { NODE_TYPE } from "./node-types";
import { stringAttr } from "./normalize-read";

type RenderMarkdown = (
  node: JSONContent,
  helpers: MarkdownRendererHelpers,
  context: RenderContext,
) => string;

type EscapeText = (markdown: string) => string;

export const CODE_SPAN_NODE_NAME = "anbaseCodeSpan";

function textOf(node: JSONContent): string {
  return (node.content ?? []).map((child) => child.text ?? "").join("");
}

function stringAttrOf(node: JSONContent, name: string): string {
  return stringAttr(node.attrs, name) ?? "";
}

const renderCodeBlock: RenderMarkdown = (node) =>
  fencedCode(textOf(node), node.attrs?.language);

// Marks are rendered from a placeholder node, so the link sees its attrs but
// never its label; the label goes through Tiptap's own escaping.
const renderLink: RenderMarkdown = (node, helpers) =>
  markdownLink(
    helpers.renderChildren(node),
    stringAttrOf(node, "href"),
    node.attrs?.title,
  );

const RENDERERS: Readonly<Record<string, RenderMarkdown>> = {
  [NODE_TYPE.codeBlock]: renderCodeBlock,
  [INLINE_MARK.link]: renderLink,
};

// A code mark's renderer also only sees a placeholder, so code-marked text is
// swapped for this node before writing: its delimiter depends on the text.
const codeSpanNode = Node.create({
  name: CODE_SPAN_NODE_NAME,
  group: "inline",
  inline: true,
  atom: true,
  renderMarkdown: (node: JSONContent) => codeSpan(stringAttrOf(node, "text")),
});

// Text is written from inside the block's own renderer, so the escape wraps
// the rendered children, where the start of each line is known.
const TEXT_ESCAPES: Readonly<Record<string, EscapeText>> = {
  [NODE_TYPE.paragraph]: escapeBlockStarts,
  [NODE_TYPE.heading]: escapeHeadingText,
};

function escapingText(
  base: RenderMarkdown,
  escapeText: EscapeText,
): RenderMarkdown {
  return (node, helpers, context) =>
    base(
      node,
      {
        ...helpers,
        renderChildren: (nodes, separator) =>
          escapeText(helpers.renderChildren(nodes, separator)),
      },
      context,
    );
}

function rendererFor(extension: AnyExtension): RenderMarkdown | undefined {
  const own = RENDERERS[extension.name];
  if (own !== undefined) return own;
  const escapeText = TEXT_ESCAPES[extension.name];
  const base = getExtensionField<RenderMarkdown | undefined>(
    extension,
    "renderMarkdown",
  );
  if (escapeText === undefined || base === undefined) return undefined;
  return escapingText(base, escapeText);
}

// Tiptap's tokenizers run ahead of marked's grammar: OrderedList's splits the
// rest of the input at every block start (quadratic) and reads `Mr. Smith` as
// a list; Mention's `[@ id]` shortcode forges mentions. Each is replaced by a
// disabled one, because an `undefined` override falls back to the parent's,
// and marked's own list rule reads `1.` and `1)`.
function disabledTokenizer(
  extension: AnyExtension,
): MarkdownTokenizer | undefined {
  const tokenizer = getExtensionField<MarkdownTokenizer | undefined>(
    extension,
    "markdownTokenizer",
  );
  if (tokenizer === undefined) return undefined;
  return {
    name: tokenizer.name,
    level: tokenizer.level,
    start: () => -1,
    tokenize: () => undefined,
  };
}

const NO_EXTENSIONS = () => [];

function isBundle(extension: AnyExtension): boolean {
  return getExtensionField(extension, "addExtensions") !== undefined;
}

// The manager flattens what it is given again, so a bundle such as StarterKit
// would re-add unpatched copies of its children ahead of ours; its children
// are already in the flattened list, so it keeps none of its own.
function forMarkdown(extension: AnyExtension): AnyExtension {
  return extension.extend({
    renderMarkdown: rendererFor(extension),
    markdownTokenizer: disabledTokenizer(extension),
    addExtensions: isBundle(extension) ? NO_EXTENSIONS : undefined,
  });
}

export function withSafeRenderers(extensions: AnyExtension[]): AnyExtension[] {
  return [...flattenExtensions(extensions).map(forMarkdown), codeSpanNode];
}
