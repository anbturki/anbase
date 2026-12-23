"use client";

import { useMemo } from "react";
import { MarkdownBody } from "./markdown/body";
import {
  DEFAULT_MARKDOWN,
  DEFAULT_MARKDOWN_LABELS,
  type MarkdownLabels,
} from "./markdown/constants";
import type {
  MarkdownCodeBlockProps,
  MarkdownComponents,
} from "./markdown/context";
import { MarkdownLinkConfirm } from "./markdown/link-confirm";
import type { MarkdownPluginList } from "./markdown/plugin-identity";
import type { MarkdownProps } from "./markdown/props";
import { useElementConfig, useIdPrefix } from "./markdown/use-element-config";
import { useLinkConfirm } from "./markdown/use-link-confirm";
import { useMarkdownPipeline } from "./markdown/use-pipeline";
import { useShallowStable } from "./markdown/use-stable";

export { MarkdownImage } from "./markdown/blocks";
export {
  DEFAULT_MARKDOWN,
  DEFAULT_MARKDOWN_LABELS,
  MARKDOWN_ANY_ORIGIN,
  MARKDOWN_BLOCK_POLICIES,
  MARKDOWN_DIRECTIONS,
  MARKDOWN_IMAGE_PROTOCOLS,
  MARKDOWN_LINK_TARGETS,
  type MarkdownBlockPolicy,
  type MarkdownDirection,
  type MarkdownHealOptions,
  type MarkdownLabels,
  type MarkdownLinkTarget,
} from "./markdown/constants";
export type {
  MarkdownCodeBlockProps,
  MarkdownComponents,
  MarkdownLinkComponent,
} from "./markdown/context";
export { MarkdownLink } from "./markdown/link";
export type { MarkdownOpenLink } from "./markdown/link-confirm";
export {
  MarkdownPlainText,
  type MarkdownPlainTextProps,
} from "./markdown/plain-text";
export type { MarkdownPluginList } from "./markdown/plugin-identity";
export type { MarkdownProps } from "./markdown/props";

const NO_PLUGINS: MarkdownPluginList = [];
const NO_COMPONENTS: MarkdownComponents = {};
const NO_CODE_BLOCK_PROPS: MarkdownCodeBlockProps = {};
const NO_LABELS: Partial<MarkdownLabels> = {};

export function Markdown({
  text,
  streaming = DEFAULT_MARKDOWN.streaming,
  heal = DEFAULT_MARKDOWN.heal,
  gfm = DEFAULT_MARKDOWN.gfm,
  linkProtocols = DEFAULT_MARKDOWN.linkProtocols,
  linkOrigins = DEFAULT_MARKDOWN.linkOrigins,
  relativeLinks = DEFAULT_MARKDOWN.relativeLinks,
  linkTarget = DEFAULT_MARKDOWN.linkTarget,
  linkRel = DEFAULT_MARKDOWN.linkRel,
  linkComponent = DEFAULT_MARKDOWN.linkComponent,
  blockedLinks = DEFAULT_MARKDOWN.blockedLinks,
  imageOrigins = DEFAULT_MARKDOWN.imageOrigins,
  imageProtocols = DEFAULT_MARKDOWN.imageProtocols,
  blockedImages = DEFAULT_MARKDOWN.blockedImages,
  confirmExternalLinks = DEFAULT_MARKDOWN.confirmExternalLinks,
  onExternalLink,
  onOpenLink,
  components = NO_COMPONENTS,
  codeBlockProps = NO_CODE_BLOCK_PROPS,
  remarkPlugins = NO_PLUGINS,
  rehypePlugins = NO_PLUGINS,
  headingOffset = DEFAULT_MARKDOWN.headingOffset,
  dir = DEFAULT_MARKDOWN.dir,
  idPrefix,
  labels = NO_LABELS,
  limits = DEFAULT_MARKDOWN.limits,
  renderFallback,
  ...props
}: MarkdownProps) {
  const stableLabels = useShallowStable(labels);
  const resolvedLabels = useMemo(
    () => ({ ...DEFAULT_MARKDOWN_LABELS, ...stableLabels }),
    [stableLabels],
  );
  const resolvedIdPrefix = useIdPrefix(idPrefix);
  const confirm = useLinkConfirm({
    enabled: confirmExternalLinks,
    onExternalLink,
    onOpenLink,
    linkRel,
    linkTarget,
    labels: resolvedLabels,
  });
  const { pipeline, key } = useMarkdownPipeline({
    gfm,
    heal,
    components,
    remarkPlugins,
    rehypePlugins,
    labels: resolvedLabels,
    linkProtocols,
    linkOrigins,
    relativeLinks,
    blockedLinks,
    imageOrigins,
    imageProtocols,
    blockedImages,
    idPrefix: resolvedIdPrefix,
  });
  const elementConfig = useElementConfig({
    linkTarget,
    linkRel,
    linkComponent,
    blockedLinks,
    blockedImages,
    idPrefix: resolvedIdPrefix,
    headingOffset,
    labels: resolvedLabels,
    codeBlockProps,
    onExternalLink: confirm.onExternalLink,
  });

  return (
    <div aria-busy={streaming} {...props} data-prose="">
      <MarkdownBody
        key={key}
        text={text}
        streaming={streaming}
        dir={dir}
        pipeline={pipeline}
        elementConfig={elementConfig}
        limits={limits}
        renderFallback={renderFallback}
      />
      {confirm.dialog && <MarkdownLinkConfirm {...confirm.dialog} />}
    </div>
  );
}
