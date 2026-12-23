import { EMAIL_CLASS, TEXT_ALIGN } from "./blocks";
import {
  EMAIL_COLOR_SCHEME,
  type EmailColorScheme,
  type EmailLocale,
} from "./email-template";
import { escapeHtml } from "./escape";
import type { EmailColors, EmailTheme } from "./theme";

// React Email's Preview: clients fill the inbox preview with whatever text
// follows the preheader, so it is padded with invisible characters up to
// 200 (github.com/resend/react-email, components/preview/preview.tsx).
const PREHEADER_LENGTH = 200;
const PREHEADER_PADDING = "\u00a0\u200c\u200b\u200d\u200e\u200f\ufeff";

function preheaderHtml(preheader: string | undefined): string {
  if (preheader === undefined || preheader === "") return "";
  // Array.from iterates code points (ECMA-262 %StringIteratorPrototype%), so
  // the cut never splits a surrogate pair.
  const points = Array.from(preheader).slice(0, PREHEADER_LENGTH);
  const text = points.join("");
  const padding = PREHEADER_PADDING.repeat(PREHEADER_LENGTH - points.length);
  return `<div style="display:none;overflow:hidden;line-height:1px;opacity:0;max-height:0;max-width:0">${escapeHtml(text)}${padding}</div>`;
}

// Inline styles carry the light theme; this block swaps in the dark one
// where the client supports prefers-color-scheme.
function darkStyle(dark: EmailColors): string {
  return `@media (prefers-color-scheme: dark) {
  .${EMAIL_CLASS.body} { background: ${dark.background} !important; color: ${dark.text} !important; }
  .${EMAIL_CLASS.card} { background: ${dark.surface} !important; color: ${dark.text} !important; border-color: ${dark.border} !important; }
  .${EMAIL_CLASS.muted} { color: ${dark.mutedText} !important; }
  .${EMAIL_CLASS.code} { background: ${dark.codeBackground} !important; }
  .${EMAIL_CLASS.button} { background: ${dark.accent} !important; }
  .${EMAIL_CLASS.buttonLink} { color: ${dark.accentText} !important; }
  .${EMAIL_CLASS.divider} { border-top-color: ${dark.border} !important; }
}`;
}

function styleRules(
  schemes: readonly EmailColorScheme[],
  theme: EmailTheme,
): string {
  const declared = schemes.join(" ");
  const rules = [
    `:root { color-scheme: ${declared}; supported-color-schemes: ${declared}; }`,
  ];
  if (schemes.includes(EMAIL_COLOR_SCHEME.dark))
    rules.push(darkStyle(theme.darkColors));
  return rules.join("\n");
}

/**
 * The color-scheme metas and stylesheet; none when no scheme is declared,
 * so the client renders the inline light styles as its own settings say.
 */
function schemeHead(
  schemes: readonly EmailColorScheme[],
  theme: EmailTheme,
  subject: string,
): string {
  const title = `<title>${subject}</title>`;
  if (!schemes.length) return title;
  const declared = schemes.join(" ");
  return `<meta name="color-scheme" content="${declared}">
<meta name="supported-color-schemes" content="${declared}">
${title}
<style>
${styleRules(schemes, theme)}
</style>`;
}

export interface LayoutParts {
  subject: string;
  preheader?: string;
  body: string;
  footer?: string;
}

function footerHtml(footer: string | undefined, theme: EmailTheme): string {
  if (footer === undefined || footer === "") return "";
  return `<p class="${EMAIL_CLASS.muted}" style="margin:${theme.blockGap} 0 0;font-size:${theme.noteSize};line-height:${theme.lineHeight};color:${theme.colors.mutedText}">${escapeHtml(footer)}</p>`;
}

/**
 * The document around the blocks, after Maizzle's Layout
 * (github.com/maizzle/framework, src/components/Layout.vue): color-scheme
 * metas, no reformatting on Apple Mail, and lang/dir on both the document
 * and the article, since some clients drop <html> and <body>.
 */
export function layoutHtml(
  parts: LayoutParts,
  locale: EmailLocale,
  theme: EmailTheme,
  schemes: readonly EmailColorScheme[],
): string {
  const { colors } = theme;
  const lang = escapeHtml(locale.lang);
  const align = TEXT_ALIGN[locale.dir];
  const subject = escapeHtml(parts.subject);
  return `<!doctype html>
<html lang="${lang}" dir="${locale.dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="format-detection" content="telephone=no, date=no, address=no, email=no, url=no">
${schemeHead(schemes, theme, subject)}
</head>
<body class="${EMAIL_CLASS.body}" style="margin:0;padding:0;background:${colors.background};color:${colors.text}">
${preheaderHtml(parts.preheader)}
<div role="article" aria-roledescription="email" aria-label="${subject}" lang="${lang}" dir="${locale.dir}" style="font-family:${theme.fontFamily};font-size:${theme.fontSize}">
<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:${theme.pagePadding}">
<table role="presentation" class="${EMAIL_CLASS.card}" width="100%" border="0" cellpadding="0" cellspacing="0" style="max-width:${theme.contentWidth};background:${colors.surface};color:${colors.text};border:${theme.borderWidth} solid ${colors.border};border-radius:${theme.radius}"><tr><td style="padding:${theme.cardPadding};text-align:${align}">
${parts.body}
</td></tr></table>
${footerHtml(parts.footer, theme)}
</td></tr></table>
</div>
</body>
</html>
`;
}
