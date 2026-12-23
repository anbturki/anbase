"use client";

import { useMemo, useState } from "react";
import type { MarkdownLabels, MarkdownLinkTarget } from "./constants";
import {
  type MarkdownLinkConfirmProps,
  type MarkdownOpenLink,
  openWithRel,
} from "./link-confirm";

export interface LinkConfirmOptions {
  enabled: boolean;
  onExternalLink?: (url: string) => void;
  onOpenLink?: MarkdownOpenLink;
  linkRel: string;
  linkTarget: MarkdownLinkTarget;
  labels: MarkdownLabels;
}

export interface LinkConfirm {
  onExternalLink?: (url: string) => void;
  dialog?: MarkdownLinkConfirmProps;
}

// A caller's own onExternalLink replaces the built-in dialog.
export function useLinkConfirm(options: LinkConfirmOptions): LinkConfirm {
  const { enabled, onExternalLink, onOpenLink, linkRel } = options;
  const [pendingUrl, setPendingUrl] = useState<string | null>(null);
  const onOpen = useMemo(
    () => onOpenLink ?? openWithRel(linkRel),
    [onOpenLink, linkRel],
  );
  if (onExternalLink !== undefined) return { onExternalLink };
  if (!enabled) return {};
  return {
    onExternalLink: setPendingUrl,
    dialog: {
      url: pendingUrl,
      target: options.linkTarget,
      labels: options.labels,
      onOpen,
      onClose: () => setPendingUrl(null),
    },
  };
}
