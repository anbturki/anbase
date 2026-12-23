import { type Extensions, getSchema } from "@tiptap/core";
import { useCallback, useMemo } from "react";
import type { BlockKind, InlineMark } from "./constants";
import type { LinkPolicy } from "./links";
import { type MentionTriggers, normalizeDocument } from "./normalize";
import type { EditorDocument } from "./types";

export interface UseNormalizeOptions {
  extensions: Extensions;
  blocks: readonly BlockKind[];
  marks: readonly InlineMark[];
  links: LinkPolicy;
  maxDepth: number;
  sources: MentionTriggers;
}

// Normalizes against the editor's real schema, so node and mark types a
// consumer's own extensions define survive `value`/`defaultValue`.
export function useNormalize({
  extensions,
  blocks,
  marks,
  links,
  maxDepth,
  sources,
}: UseNormalizeOptions) {
  const schema = useMemo(() => getSchema(extensions), [extensions]);
  return useCallback(
    (doc: EditorDocument) =>
      normalizeDocument(doc, {
        blocks,
        marks,
        links,
        schema,
        maxDepth,
        sources,
      }),
    [blocks, marks, links, schema, maxDepth, sources],
  );
}
