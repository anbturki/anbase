"use client";

import {
  type ComponentProps,
  type MouseEvent,
  type ReactNode,
  useContext,
} from "react";
import type { ExtraProps } from "streamdown";
import {
  MARKDOWN_BLOCK_POLICY,
  MARKDOWN_NEW_TAB_TARGET,
  type MarkdownBlockPolicy,
} from "./constants";
import { MarkdownElementContext } from "./context";
import { isAbsoluteUrl, isWebUrl } from "./url";

const MIDDLE_BUTTON = 1;

// Sanitize prefixes every id; in-page links need the same prefix to land.
function prefixFragment(href: string, prefix: string): string {
  const target = href.slice(1);
  if (target === "" || target.startsWith(prefix)) return href;
  return `#${prefix}${target}`;
}

export function Blocked({
  policy,
  children,
}: {
  policy: MarkdownBlockPolicy;
  children: ReactNode;
}) {
  if (policy === MARKDOWN_BLOCK_POLICY.remove) return null;
  return <span data-slot="markdown-blocked">{children}</span>;
}

function hrefFor(href: string, idPrefix: string): string {
  if (href.startsWith("#")) return prefixFragment(href, idPrefix);
  return href;
}

export function MarkdownLink({
  node: _node,
  href,
  target: _target,
  rel: _rel,
  children,
  ...props
}: ComponentProps<"a"> & ExtraProps) {
  const config = useContext(MarkdownElementContext);
  if (href === undefined || href === "") {
    return <Blocked policy={config.blockedLinks}>{children}</Blocked>;
  }
  if (!isAbsoluteUrl(href)) {
    const InAppLink = config.linkComponent;
    return (
      <InAppLink {...props} href={hrefFor(href, config.idPrefix)}>
        {children}
      </InAppLink>
    );
  }
  if (!isWebUrl(href)) {
    return (
      <a {...props} href={href}>
        {children}
      </a>
    );
  }
  const intercept = (event: MouseEvent<HTMLAnchorElement>) => {
    if (config.onExternalLink === undefined) return;
    event.preventDefault();
    config.onExternalLink(href);
  };
  const interceptMiddle = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button === MIDDLE_BUTTON) intercept(event);
  };
  return (
    <a
      {...props}
      href={href}
      target={config.linkTarget}
      rel={config.linkRel}
      onClick={intercept}
      onAuxClick={interceptMiddle}
    >
      {children}
      {config.linkTarget === MARKDOWN_NEW_TAB_TARGET && (
        <span className="sr-only"> {config.labels.newTabHint}</span>
      )}
    </a>
  );
}
