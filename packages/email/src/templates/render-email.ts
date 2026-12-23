import { InvalidEmailConfigError, InvalidEmailLinkError } from "../errors";
import { blockHtml, blockText } from "./blocks";
import { resolveColorSchemes } from "./color-schemes";
import {
  DEFAULT_EMAIL_LOCALE,
  EMAIL_COLOR_SCHEMES,
  EMAIL_DIRECTIONS,
  type EmailBlock,
  type EmailContent,
  type EmailLocale,
  type EmailTemplate,
  type RenderEmailOptions,
  type RenderedEmail,
} from "./email-template";
import { layoutHtml } from "./layout";
import {
  EMAIL_TEXT_DEFAULTS,
  mergeTextOptions,
  resolveTextFormat,
} from "./text-format";
import { mergeThemeOverrides, resolveEmailTheme } from "./theme";

export const EMAIL_RENDER_DEFAULTS = {
  linkProtocols: ["https:", "http:"],
  colorSchemes: EMAIL_COLOR_SCHEMES,
  text: EMAIL_TEXT_DEFAULTS,
} as const;

// A URL scheme as the URL standard's `protocol` getter returns it
// (url.spec.whatwg.org/#dom-url-protocol): lowercase, ending in ":".
const PROTOCOL = /^[a-z][a-z0-9+.-]*:$/;

function normaliseProtocols(protocols: readonly string[]): string[] {
  return protocols.map((entry) => {
    const lower = entry.toLowerCase();
    const protocol = lower.endsWith(":") ? lower : `${lower}:`;
    if (PROTOCOL.test(protocol)) return protocol;
    throw new InvalidEmailConfigError(
      `email render: linkProtocols entry ${JSON.stringify(entry)} is not a URL scheme such as https`,
    );
  });
}

function checkLocale(locale: EmailLocale): void {
  const known = EMAIL_DIRECTIONS.some((dir) => dir === locale.dir);
  if (!known) {
    throw new InvalidEmailConfigError(
      `email locale: dir must be one of ${EMAIL_DIRECTIONS.join(", ")}`,
    );
  }
}

function isAllowedLink(href: string, protocols: readonly string[]): boolean {
  if (!URL.canParse(href)) return false;
  return protocols.includes(new URL(href).protocol);
}

// Both parts get the URL as the parser serialises it: the parser drops tab
// and newline (url.spec.whatwg.org/#concept-basic-url-parser), which would
// otherwise split the raw href across lines of the text part.
function normaliseLinks(
  blocks: readonly EmailBlock[],
  protocols: readonly string[],
): EmailBlock[] {
  return blocks.map((block) => {
    if (block.kind !== "button") return block;
    if (!isAllowedLink(block.href, protocols)) {
      throw new InvalidEmailLinkError(block.label);
    }
    return { ...block, href: new URL(block.href).href };
  });
}

/**
 * Renders a message to its html and text parts. Every string in `content`
 * is escaped, button links must be absolute URLs on an allowed scheme, and
 * the html follows `locale` for `lang`, `dir` and alignment.
 */
export function renderEmail(
  content: EmailContent,
  options: RenderEmailOptions = {},
): RenderedEmail {
  const locale = options.locale ?? DEFAULT_EMAIL_LOCALE;
  checkLocale(locale);
  const protocols =
    options.linkProtocols ?? EMAIL_RENDER_DEFAULTS.linkProtocols;
  const blocks = normaliseLinks(content.blocks, normaliseProtocols(protocols));
  const theme = resolveEmailTheme(options.theme);
  const schemes = resolveColorSchemes(
    options.colorSchemes ?? EMAIL_RENDER_DEFAULTS.colorSchemes,
  );
  const format = resolveTextFormat(options.text);
  const body = blocks.map((block) => blockHtml(block, theme)).join("\n");
  const texts = blocks.map((block) => blockText(block, format));
  if (content.footer !== undefined && content.footer !== "") {
    texts.push(content.footer);
  }
  return {
    subject: content.subject,
    html: layoutHtml({ ...content, body }, locale, theme, schemes),
    text: `${texts.join(format.separator)}\n`,
  };
}

/**
 * A template from a function of the props and locale, rendered with
 * `renderEmail`. `defaults` apply to every render; options passed to
 * `render` win over them, a theme and `text` field by field.
 */
export function defineEmailTemplate<Props>(
  build: (props: Props, locale: EmailLocale) => EmailContent,
  defaults: RenderEmailOptions = {},
): EmailTemplate<Props> {
  return {
    async render(props, options = {}) {
      const locale = options.locale ?? defaults.locale ?? DEFAULT_EMAIL_LOCALE;
      return renderEmail(build(props, locale), {
        locale,
        theme: mergeThemeOverrides(defaults.theme, options.theme),
        linkProtocols: options.linkProtocols ?? defaults.linkProtocols,
        colorSchemes: options.colorSchemes ?? defaults.colorSchemes,
        text: mergeTextOptions(defaults.text, options.text),
      });
    },
  };
}
