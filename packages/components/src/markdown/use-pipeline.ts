"use client";

import { useMemo } from "react";
import type { StreamdownProps } from "streamdown";
import {
  DEFAULT_MARKDOWN,
  type MarkdownHealOptions,
  type MarkdownLabels,
} from "./constants";
import type { MarkdownComponents } from "./context";
import { MARKDOWN_COMPONENTS } from "./elements";
import {
  buildRehypePlugins,
  buildRemarkPlugins,
  buildRemarkRehypeOptions,
  type MarkdownSecurityOptions,
} from "./pipeline";
import type { MarkdownPluginList } from "./plugin-identity";
import { createUrlTransform } from "./url";
import { useChangeCount, useShallowStable } from "./use-stable";

export type MarkdownPipeline = Required<
  Pick<
    StreamdownProps,
    "rehypePlugins" | "remarkPlugins" | "remarkRehypeOptions" | "urlTransform"
  >
> &
  Pick<StreamdownProps, "remend"> & { components: MarkdownComponents };

export interface MarkdownPipelineOptions extends MarkdownSecurityOptions {
  gfm: boolean;
  heal: false | MarkdownHealOptions;
  components: MarkdownComponents;
  remarkPlugins: MarkdownPluginList;
  rehypePlugins: MarkdownPluginList;
  labels: MarkdownLabels;
}

// Everything streamdown's own memo ignores while the text is unchanged
// (plugins, components, urlTransform, remend) lives here, and a new pipeline
// gets a new key so streamdown remounts with it.
export function useMarkdownPipeline(options: MarkdownPipelineOptions): {
  pipeline: MarkdownPipeline;
  key: number;
} {
  const linkProtocols = useShallowStable(options.linkProtocols);
  const linkOrigins = useShallowStable(options.linkOrigins);
  const imageOrigins = useShallowStable(options.imageOrigins);
  const imageProtocols = useShallowStable(options.imageProtocols);
  const rehype = useShallowStable(options.rehypePlugins);
  const remark = useShallowStable(options.remarkPlugins);
  const components = useShallowStable(options.components);
  const heal = useShallowStable(options.heal);
  const { gfm, relativeLinks, blockedLinks, blockedImages, idPrefix } = options;
  const { footnotes, footnoteBack } = options.labels;

  const pipeline = useMemo<MarkdownPipeline>(() => {
    const security = {
      linkProtocols,
      linkOrigins,
      relativeLinks,
      blockedLinks,
      imageOrigins,
      imageProtocols,
      blockedImages,
      idPrefix,
    };
    const remend =
      heal === false ? undefined : { ...DEFAULT_MARKDOWN.heal, ...heal };
    return {
      rehypePlugins: buildRehypePlugins(rehype, security),
      remarkPlugins: buildRemarkPlugins(gfm, remark),
      remarkRehypeOptions: buildRemarkRehypeOptions({
        footnotes,
        footnoteBack,
      }),
      components: { ...MARKDOWN_COMPONENTS, ...components },
      urlTransform: createUrlTransform(
        linkProtocols,
        imageProtocols,
        relativeLinks,
      ),
      remend,
    };
  }, [
    linkProtocols,
    linkOrigins,
    relativeLinks,
    blockedLinks,
    imageOrigins,
    imageProtocols,
    blockedImages,
    idPrefix,
    heal,
    rehype,
    remark,
    gfm,
    footnotes,
    footnoteBack,
    components,
  ]);

  return { pipeline, key: useChangeCount(pipeline) };
}
