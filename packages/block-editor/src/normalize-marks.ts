import type { LinkPolicy } from "@anbase/components";
import type { JSONContent } from "@tiptap/core";
import type { Schema } from "@tiptap/pm/model";
import { INLINE_MARK } from "./constants";
import { isAllowedHref } from "./links";
import { OWNED_MARK_TYPES } from "./node-types";
import { type RawMark, readMark, stringAttr } from "./normalize-read";

export type MarkJSON = NonNullable<JSONContent["marks"]>[number];

export interface MarkContext {
  marks: ReadonlySet<string>;
  links: LinkPolicy;
  protocols: ReadonlySet<string>;
  schema: Schema | undefined;
}

// Only these survive: stored rel/target/class never override the configured
// link policy, and unknown attributes (onclick, style) never reach a renderer.
const LINK_ATTRIBUTES: ReadonlySet<string> = new Set(["href", "title"]);

function linkMark(mark: RawMark, context: MarkContext): MarkJSON | null {
  const href = stringAttr(mark.attrs, "href");
  if (href === null || !isAllowedHref(href, context.links, context.protocols)) {
    return null;
  }
  const attrs = Object.fromEntries(
    Object.entries(mark.attrs ?? {}).filter(([name]) =>
      LINK_ATTRIBUTES.has(name),
    ),
  );
  return { type: mark.type, attrs };
}

function cleanMark(mark: RawMark, context: MarkContext): MarkJSON | null {
  if (!OWNED_MARK_TYPES.has(mark.type)) {
    const known = context.schema?.marks[mark.type] !== undefined;
    return known ? { type: mark.type, attrs: mark.attrs } : null;
  }
  if (!context.marks.has(mark.type)) return null;
  if (mark.type === INLINE_MARK.link) return linkMark(mark, context);
  return { type: mark.type };
}

// Tiptap's code mark excludes every other mark. When it meets a link the
// link wins, so the URL is kept and only the monospace styling is lost.
function resolveCode(marks: MarkJSON[]): MarkJSON[] {
  const code = marks.find((mark) => mark.type === INLINE_MARK.code);
  if (code === undefined || marks.length === 1) return marks;
  const hasLink = marks.some((mark) => mark.type === INLINE_MARK.link);
  if (hasLink) return marks.filter((mark) => mark !== code);
  return [code];
}

export function cleanMarks(
  values: readonly unknown[],
  context: MarkContext,
): MarkJSON[] | undefined {
  const byType = new Map<string, MarkJSON>();
  for (const value of values) {
    const raw = readMark(value);
    if (raw === null || byType.has(raw.type)) continue;
    const mark = cleanMark(raw, context);
    if (mark !== null) byType.set(raw.type, mark);
  }
  const marks = resolveCode([...byType.values()]);
  return marks.length ? marks : undefined;
}
