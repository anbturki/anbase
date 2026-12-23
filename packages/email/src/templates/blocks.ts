import type { EmailBlock, EmailDirection } from "./email-template";
import { escapeHtml } from "./escape";
import { codeText, type EmailTextFormat, linkText } from "./text-format";
import type { EmailTheme } from "./theme";

/** The classes the dark-mode stylesheet targets. */
export const EMAIL_CLASS = {
  body: "em-body",
  card: "em-card",
  muted: "em-muted",
  code: "em-code",
  button: "em-button",
  buttonLink: "em-button-link",
  divider: "em-divider",
} as const;

export const TEXT_ALIGN: Readonly<Record<EmailDirection, string>> = {
  ltr: "left",
  rtl: "right",
};

function heading(text: string, theme: EmailTheme): string {
  return `<h1 style="margin:0 0 ${theme.blockGap};font-size:${theme.headingSize};line-height:${theme.headingLineHeight};font-weight:${theme.fontWeightStrong}">${escapeHtml(text)}</h1>`;
}

function paragraph(text: string, theme: EmailTheme): string {
  return `<p style="margin:0 0 ${theme.blockGap};font-size:${theme.fontSize};line-height:${theme.lineHeight}">${escapeHtml(text)}</p>`;
}

function note(text: string, theme: EmailTheme): string {
  return `<p class="${EMAIL_CLASS.muted}" style="margin:0 0 ${theme.blockGap};font-size:${theme.noteSize};line-height:${theme.lineHeight};color:${theme.colors.mutedText}">${escapeHtml(text)}</p>`;
}

// A code reads left to right in every language, so it keeps dir="ltr".
function code(value: string, label: string | undefined, theme: EmailTheme) {
  const box = `<p class="${EMAIL_CLASS.code}" dir="ltr" style="margin:0 0 ${theme.blockGap};padding:${theme.blockGap};background:${theme.colors.codeBackground};border-radius:${theme.radius};font-family:${theme.monoFontFamily};font-size:${theme.codeSize};font-weight:${theme.fontWeightStrong};letter-spacing:${theme.codeLetterSpacing};text-align:center">${escapeHtml(value)}</p>`;
  if (label === undefined) return box;
  return `${note(label, theme)}${box}`;
}

// A table cell carries the background, which Outlook's Word engine paints
// where it ignores padding on a link.
function button(href: string, label: string, theme: EmailTheme): string {
  const { accent, accentText } = theme.colors;
  const link = `<a class="${EMAIL_CLASS.buttonLink}" href="${escapeHtml(href)}" target="_blank" rel="noopener" style="display:inline-block;padding:${theme.buttonPadding};font-size:${theme.fontSize};font-weight:${theme.fontWeightStrong};line-height:${theme.buttonLineHeight};color:${accentText};text-decoration:none;border-radius:${theme.radius}">${escapeHtml(label)}</a>`;
  return `<table role="presentation" border="0" cellpadding="0" cellspacing="0" style="margin:0 0 ${theme.blockGap}"><tr><td class="${EMAIL_CLASS.button}" style="border-radius:${theme.radius};background:${accent}">${link}</td></tr></table>`;
}

function divider(theme: EmailTheme): string {
  return `<hr class="${EMAIL_CLASS.divider}" style="border:0;border-top:${theme.borderWidth} solid ${theme.colors.border};margin:${theme.blockGap} 0">`;
}

export function blockHtml(block: EmailBlock, theme: EmailTheme): string {
  switch (block.kind) {
    case "heading":
      return heading(block.text, theme);
    case "paragraph":
      return paragraph(block.text, theme);
    case "code":
      return code(block.code, block.label, theme);
    case "button":
      return button(block.href, block.label, theme);
    case "note":
      return note(block.text, theme);
    case "divider":
      return divider(theme);
    case "html":
      return block.html;
  }
}

export function blockText(block: EmailBlock, format: EmailTextFormat): string {
  switch (block.kind) {
    case "heading":
    case "paragraph":
    case "note":
      return block.text;
    case "code":
      if (block.label === undefined) return block.code;
      return codeText(format.code, block.label, block.code);
    case "button":
      return linkText(format.link, block.label, block.href);
    case "divider":
      return format.divider;
    case "html":
      return block.text;
  }
}
