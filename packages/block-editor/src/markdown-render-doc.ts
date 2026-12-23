import type { JSONContent } from "@tiptap/core";
import { INLINE_MARK } from "./constants";
import { CODE_SPAN_NODE_NAME } from "./markdown-render-extensions";
import { NODE_TYPE } from "./node-types";
import { sameMarks } from "./normalize-shape";

export type LinkCollision = (run: JSONContent[]) => boolean;

function hasMark(node: JSONContent, type: string): boolean {
  return (node.marks ?? []).some((mark) => mark.type === type);
}

function withoutMark(node: JSONContent, type: string): JSONContent {
  const marks = (node.marks ?? []).filter((mark) => mark.type !== type);
  return { ...node, marks: marks.length ? marks : undefined };
}

function isCodeText(node: JSONContent): boolean {
  return node.type === NODE_TYPE.text && hasMark(node, INLINE_MARK.code);
}

function isLinkText(node: JSONContent): boolean {
  return node.type === NODE_TYPE.text && hasMark(node, INLINE_MARK.link);
}

function codeSpanOf(node: JSONContent): JSONContent {
  const rest = withoutMark(node, INLINE_MARK.code);
  return {
    type: CODE_SPAN_NODE_NAME,
    attrs: { text: node.text ?? "" },
    marks: rest.marks,
  };
}

function joinsSpan(previous: JSONContent | undefined, next: JSONContent) {
  const bothSpans =
    previous?.type === CODE_SPAN_NODE_NAME && next.type === CODE_SPAN_NODE_NAME;
  return bothSpans && sameMarks(previous, next);
}

function codeSpans(nodes: JSONContent[]): JSONContent[] {
  const out: JSONContent[] = [];
  for (const node of nodes) {
    const next = isCodeText(node) ? codeSpanOf(node) : node;
    const previous = out.at(-1);
    if (previous !== undefined && joinsSpan(previous, next)) {
      const text = `${previous.attrs?.text}${next.attrs?.text}`;
      out[out.length - 1] = { ...previous, attrs: { text } };
    } else {
      out.push(next);
    }
  }
  return out;
}

function flushRun(run: JSONContent[], collides: LinkCollision) {
  if (!run.length || !collides(run)) return run;
  return run.map((node) => withoutMark(node, INLINE_MARK.link));
}

// A link opens with an unescaped `[`, so a label that reads as a mention
// token right after it would parse back as one; such a run loses its link.
function unforgeableLinks(nodes: JSONContent[], collides: LinkCollision) {
  const out: JSONContent[] = [];
  let run: JSONContent[] = [];
  for (const node of nodes) {
    if (isLinkText(node)) {
      run.push(node);
      continue;
    }
    out.push(...flushRun(run, collides), node);
    run = [];
  }
  out.push(...flushRun(run, collides));
  return out;
}

export function prepareForMarkdown(
  node: JSONContent,
  collides: LinkCollision,
): JSONContent {
  if (node.content === undefined) return node;
  const children = node.content.map((child) =>
    prepareForMarkdown(child, collides),
  );
  const content = codeSpans(unforgeableLinks(children, collides));
  return { ...node, content };
}
