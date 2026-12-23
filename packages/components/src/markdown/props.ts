import type { ComponentProps, ReactNode } from "react";
import type { MarkdownLimits } from "../markdown-limits";
import type {
  MarkdownBlockPolicy,
  MarkdownDirection,
  MarkdownHealOptions,
  MarkdownLabels,
  MarkdownLinkTarget,
} from "./constants";
import type {
  MarkdownCodeBlockProps,
  MarkdownComponents,
  MarkdownLinkComponent,
} from "./context";
import type { MarkdownOpenLink } from "./link-confirm";
import type { MarkdownPluginList } from "./plugin-identity";

export interface MarkdownProps
  extends Omit<ComponentProps<"div">, "children" | "dir"> {
  text: string;
  streaming?: boolean;
  heal?: false | MarkdownHealOptions;
  gfm?: boolean;
  linkProtocols?: readonly string[];
  linkOrigins?: readonly string[];
  relativeLinks?: boolean;
  linkTarget?: MarkdownLinkTarget;
  linkRel?: string;
  linkComponent?: MarkdownLinkComponent;
  blockedLinks?: MarkdownBlockPolicy;
  imageOrigins?: readonly string[];
  imageProtocols?: readonly string[];
  blockedImages?: MarkdownBlockPolicy;
  confirmExternalLinks?: boolean;
  onExternalLink?: (url: string) => void;
  onOpenLink?: MarkdownOpenLink;
  components?: MarkdownComponents;
  codeBlockProps?: MarkdownCodeBlockProps;
  remarkPlugins?: MarkdownPluginList;
  rehypePlugins?: MarkdownPluginList;
  headingOffset?: number;
  dir?: MarkdownDirection;
  idPrefix?: string;
  labels?: Partial<MarkdownLabels>;
  limits?: Partial<MarkdownLimits> | false;
  renderFallback?: (text: string) => ReactNode;
}
