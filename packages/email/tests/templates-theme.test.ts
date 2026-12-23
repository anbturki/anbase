import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { InvalidEmailConfigError } from "../src/errors";
import type { EmailContent } from "../src/templates/email-template";
import { renderEmail } from "../src/templates/render-email";
import {
  DEFAULT_EMAIL_THEME,
  type EmailColors,
  resolveEmailTheme,
} from "../src/templates/theme";

const CONTENT: EmailContent = {
  subject: "Sign in",
  preheader: "Your code",
  footer: "Footer",
  blocks: [
    { kind: "heading", text: "H" },
    { kind: "paragraph", text: "P" },
    { kind: "code", code: "123456", label: "Code" },
    { kind: "button", href: "https://example.com/l", label: "Go" },
    { kind: "note", text: "N" },
    { kind: "divider" },
  ],
};

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return Buffer.from(digest).toString("hex");
}

describe("theme values", () => {
  test("the default render is byte-identical to the one before the theme gained its line, weight and border fields", async () => {
    const { html, text } = renderEmail(CONTENT);
    expect(await sha256(html + text)).toBe(
      "afa3d8b466d23b6dc83422ab395c1c5b775da3c9929963281ea41fcced5e265b",
    );
  });

  test("line heights, the strong weight and the border width reach every element that used the literals", () => {
    const { html } = renderEmail(CONTENT, {
      theme: {
        lineHeight: "1.7",
        headingLineHeight: "1.1",
        buttonLineHeight: "1",
        fontWeightStrong: "bold",
        borderWidth: "2px",
      },
    });
    expect(html).toContain("line-height:1.1;font-weight:bold");
    expect(html).toContain('line-height:1.7">P</p>');
    expect(html).toContain("font-weight:bold;line-height:1;");
    expect(html).toContain("border:2px solid");
    expect(html).toContain("border-top:2px solid");
    expect(html).not.toContain("font-weight:600");
  });

  for (const [field, value] of [
    ["accent", "red&#59background:url(x)"],
    ["accent", "url(https://example.com/x)"],
    ["accent", "expression(alert(1))"],
    ["accent", "red"],
    ["accent", "#12345"],
  ] as const) {
    test(`a color of ${JSON.stringify(value)} is refused`, () => {
      expect(() => resolveEmailTheme({ colors: { [field]: value } })).toThrow(
        InvalidEmailConfigError,
      );
    });
  }

  for (const [field, value] of [
    ["radius", "4px;background:url(x)"],
    ["cardPadding", "expression(1)"],
    ["fontFamily", "Inter&#59"],
    ["lineHeight", "1.5;color:red"],
    ["fontWeightStrong", "950"],
  ] as const) {
    test(`${field} of ${JSON.stringify(value)} is refused`, () => {
      expect(() => resolveEmailTheme({ [field]: value })).toThrow(
        InvalidEmailConfigError,
      );
    });
  }

  test("accepts the value shapes the docs name", () => {
    expect(() =>
      resolveEmailTheme({
        radius: "8px 8px 0 0",
        fontFamily: "Inter, 'Helvetica Neue', sans-serif",
        lineHeight: "24px",
        colors: { accent: "rgba(29, 78, 216, 0.9)", border: "#abc" },
      }),
    ).not.toThrow();
  });
});

// OKLab to sRGB (bottosson.github.io/posts/oklab/), for comparing the email
// palette with @anbase/ui's oklch tokens.
function oklchToHex(l: number, c: number, h: number): string {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const lp = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const mp = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const sp = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const linear = [
    4.0767416621 * lp - 3.3077115913 * mp + 0.2309699292 * sp,
    -1.2684380046 * lp + 2.6097574011 * mp - 0.3413193965 * sp,
    -0.0041960863 * lp - 0.7034186147 * mp + 1.707614701 * sp,
  ];
  const channels = linear.map((value) => {
    const x = Math.min(1, Math.max(0, value));
    const encoded = x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055;
    return Math.round(encoded * 255)
      .toString(16)
      .padStart(2, "0");
  });
  return `#${channels.join("")}`;
}

async function tokens(selector: string): Promise<Map<string, string>> {
  const css = await Bun.file(
    join(import.meta.dir, "../../ui/tokens.css"),
  ).text();
  const start = css.indexOf(`\n${selector} {`);
  const block = css.slice(start, css.indexOf("\n}", start));
  const values = new Map<string, string>();
  for (const match of block.matchAll(
    /--([a-z-]+): oklch\(([\d.]+) ([\d.]+) ([\d.]+)\);/g,
  )) {
    const [, name, l, c, h] = match;
    if (name === undefined) continue;
    values.set(name, oklchToHex(Number(l), Number(c), Number(h)));
  }
  return values;
}

// Email colors taken from @anbase/ui's tokens; the dark `surface` (#171717)
// has no token: it raises the card off the #0a0a0a page.
type Pairs = readonly (readonly [keyof EmailColors, string])[];

const LIGHT: Pairs = [
  ["background", "muted"],
  ["surface", "card"],
  ["text", "foreground"],
  ["mutedText", "muted-foreground"],
  ["border", "border"],
  ["accent", "primary"],
  ["accentText", "primary-foreground"],
  ["codeBackground", "muted"],
];
const DARK: Pairs = [
  ["background", "background"],
  ["text", "foreground"],
  ["mutedText", "muted-foreground"],
  ["border", "muted"],
  ["accent", "primary"],
  ["accentText", "primary-foreground"],
  ["codeBackground", "muted"],
];

describe("DEFAULT_EMAIL_THEME follows @anbase/ui's tokens", () => {
  for (const [selector, pairs, colors] of [
    [":root", LIGHT, DEFAULT_EMAIL_THEME.colors],
    [".dark", DARK, DEFAULT_EMAIL_THEME.darkColors],
  ] as const) {
    test(`${selector} colors`, async () => {
      const values = await tokens(selector);
      const actual: [string, string | undefined][] = pairs.map(([field]) => [
        field,
        colors[field],
      ]);
      const expected: [string, string | undefined][] = pairs.map(
        ([field, token]) => [field, values.get(token)],
      );
      expect(actual).toEqual(expected);
    });
  }
});
