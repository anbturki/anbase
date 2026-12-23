"use client";

import { ConfirmDialog } from "../confirm-dialog";
import { windowFeatures } from "../link-policy";
import type { MarkdownLabels, MarkdownLinkTarget } from "./constants";

export type MarkdownOpenLink = (
  url: string,
  target: MarkdownLinkTarget,
) => void;

export function openWithRel(rel: string): MarkdownOpenLink {
  return (url, target) => {
    window.open(url, target, windowFeatures(rel));
  };
}

export interface MarkdownLinkConfirmProps {
  url: string | null;
  target: MarkdownLinkTarget;
  labels: MarkdownLabels;
  onOpen: MarkdownOpenLink;
  onClose: () => void;
}

export function MarkdownLinkConfirm({
  url,
  target,
  labels,
  onOpen,
  onClose,
}: MarkdownLinkConfirmProps) {
  const open = () => {
    if (url !== null) onOpen(url, target);
    onClose();
  };
  return (
    <ConfirmDialog
      open={url !== null}
      onOpenChange={(isOpen) => {
        if (!isOpen) onClose();
      }}
      title={labels.confirmTitle}
      description={labels.confirmDescription(url ?? "")}
      confirmLabel={labels.confirmOpen}
      cancelLabel={labels.confirmCancel}
      onConfirm={open}
    />
  );
}
