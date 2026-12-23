import { windowFeatures } from "@anbase/components";
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { isAllowedHref, protocolSet } from "./links";
import type { LinkConfig } from "./schema";

const EXTENSION_NAME = "blockEditorLinkClick";
const PRIMARY_BUTTON = 0;

export type BlockEditorOpenLink = (url: string, target: string) => void;

export interface LinkClickConfig {
  links: LinkConfig;
  getOpenLink: () => BlockEditorOpenLink;
}

export function openInWindow(rel: string): BlockEditorOpenLink {
  return (url, target) => {
    window.open(url, target, windowFeatures(rel));
  };
}

function clickedAnchor(event: MouseEvent, root: HTMLElement) {
  if (!(event.target instanceof Element)) return null;
  const anchor = event.target.closest("a");
  return anchor !== null && root.contains(anchor) ? anchor : null;
}

// Replaces Tiptap's own openOnClick, whose window.open passes no features
// and so leaves the opened page a handle on this one. Handling the DOM click
// (not ProseMirror's handleClick) also covers a read-only editor, where the
// browser would otherwise follow the anchor itself.
export function createLinkClick({ links, getOpenLink }: LinkClickConfig) {
  const allowed = protocolSet(links.protocols);
  return Extension.create({
    name: EXTENSION_NAME,
    addProseMirrorPlugins() {
      return [
        new Plugin({
          key: new PluginKey(EXTENSION_NAME),
          props: {
            handleDOMEvents: {
              click: (view, event) => {
                if (event.button !== PRIMARY_BUTTON) return false;
                const anchor = clickedAnchor(event, view.dom);
                if (anchor === null) return false;
                event.preventDefault();
                const href = anchor.getAttribute("href") ?? "";
                if (isAllowedHref(href, links, allowed)) {
                  getOpenLink()(href, links.target);
                }
                return true;
              },
            },
          },
        }),
      ];
    },
  });
}
