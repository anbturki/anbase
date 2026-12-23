import {
  type ComponentProps,
  type ComponentType,
  createContext,
  type JSX,
} from "react";
import type { ExtraProps } from "streamdown";
import type { CodeBlockProps } from "../code-block";
import {
  DEFAULT_MARKDOWN,
  DEFAULT_MARKDOWN_LABELS,
  type MarkdownBlockPolicy,
  type MarkdownLabels,
  type MarkdownLinkTarget,
} from "./constants";

type ElementName = keyof JSX.IntrinsicElements;

export type MarkdownComponents = {
  [Name in ElementName]?:
    | ComponentType<JSX.IntrinsicElements[Name] & ExtraProps>
    | ElementName;
} & {
  inlineCode?: ComponentType<JSX.IntrinsicElements["code"] & ExtraProps>;
};

// The copy button's name comes from `labels.copyCode` only.
export type MarkdownCodeBlockProps = Partial<
  Omit<CodeBlockProps, "code" | "language" | "copyLabel">
>;

// A router's client-side link for in-app (relative and #fragment) links. It
// receives every anchor prop and must render an anchor.
export type MarkdownLinkComponent =
  | ComponentType<ComponentProps<"a"> & { href: string }>
  | typeof DEFAULT_MARKDOWN.linkComponent;

export interface MarkdownElementConfig {
  linkTarget: MarkdownLinkTarget;
  linkRel: string;
  linkComponent: MarkdownLinkComponent;
  blockedLinks: MarkdownBlockPolicy;
  blockedImages: MarkdownBlockPolicy;
  idPrefix: string;
  headingOffset: number;
  labels: MarkdownLabels;
  codeBlockProps: MarkdownCodeBlockProps;
  onExternalLink?: (url: string) => void;
}

export const MarkdownElementContext = createContext<MarkdownElementConfig>({
  linkTarget: DEFAULT_MARKDOWN.linkTarget,
  linkRel: DEFAULT_MARKDOWN.linkRel,
  linkComponent: DEFAULT_MARKDOWN.linkComponent,
  blockedLinks: DEFAULT_MARKDOWN.blockedLinks,
  blockedImages: DEFAULT_MARKDOWN.blockedImages,
  idPrefix: DEFAULT_MARKDOWN.idPrefix,
  headingOffset: DEFAULT_MARKDOWN.headingOffset,
  labels: DEFAULT_MARKDOWN_LABELS,
  codeBlockProps: {},
});
