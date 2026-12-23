"use client";

import { useId, useMemo } from "react";
import { DEFAULT_MARKDOWN } from "./constants";
import type { MarkdownElementConfig } from "./context";
import { useShallowStable } from "./use-stable";

const ID_UNSAFE = /[^a-zA-Z\d_-]/g;

// An empty prefix switches clobbering off in the sanitizer, so ids from
// untrusted text could shadow page globals.
export function useIdPrefix(idPrefix: string | undefined): string {
  const instance = useId().replace(ID_UNSAFE, "");
  if (idPrefix === "") {
    throw new Error(
      "Markdown: idPrefix must not be empty; an empty prefix lets text set bare element ids.",
    );
  }
  return idPrefix ?? `${DEFAULT_MARKDOWN.idPrefix}${instance}-`;
}

export function useElementConfig(
  options: MarkdownElementConfig,
): MarkdownElementConfig {
  const codeBlockProps = useShallowStable(options.codeBlockProps);
  const {
    linkTarget,
    linkRel,
    linkComponent,
    blockedLinks,
    blockedImages,
    idPrefix,
    headingOffset,
    labels,
    onExternalLink,
  } = options;
  return useMemo(
    () => ({
      linkTarget,
      linkRel,
      linkComponent,
      blockedLinks,
      blockedImages,
      idPrefix,
      headingOffset,
      labels,
      codeBlockProps,
      onExternalLink,
    }),
    [
      linkTarget,
      linkRel,
      linkComponent,
      blockedLinks,
      blockedImages,
      idPrefix,
      headingOffset,
      labels,
      codeBlockProps,
      onExternalLink,
    ],
  );
}
