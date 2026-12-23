import { describe, expect, test } from "bun:test";
import { InvalidEmailConfigError } from "../src/errors";
import type {
  EmailColorScheme,
  EmailContent,
} from "../src/templates/email-template";
import {
  defineEmailTemplate,
  renderEmail,
} from "../src/templates/render-email";

const CONTENT: EmailContent = {
  subject: "Welcome",
  blocks: [
    { kind: "paragraph", text: "Hello" },
    { kind: "divider" },
    { kind: "button", href: "https://example.com/start", label: "Start" },
  ],
};

describe("colorSchemes", () => {
  test("the default declares light and dark, with the dark stylesheet", () => {
    const { html } = renderEmail(CONTENT);
    expect(html).toContain('<meta name="color-scheme" content="light dark">');
    expect(html).toContain(
      ":root { color-scheme: light dark; supported-color-schemes: light dark; }\n@media (prefers-color-scheme: dark) {",
    );
  });

  test("light only declares light and leaves out the dark stylesheet", () => {
    const { html } = renderEmail(CONTENT, { colorSchemes: ["light"] });
    expect(html).toContain('<meta name="color-scheme" content="light">');
    expect(html).toContain(
      '<meta name="supported-color-schemes" content="light">',
    );
    expect(html).toContain(
      "<style>\n:root { color-scheme: light; supported-color-schemes: light; }\n</style>",
    );
    expect(html).not.toContain("prefers-color-scheme");
  });

  test("schemes are written once, light first, whatever order they come in", () => {
    const { html } = renderEmail(CONTENT, {
      colorSchemes: ["dark", "light", "dark"],
    });
    expect(html).toContain('<meta name="color-scheme" content="light dark">');
  });

  test("an empty list declares no scheme: no metas, no stylesheet", () => {
    const { html } = renderEmail(CONTENT, { colorSchemes: [] });
    expect(html).not.toContain("color-scheme");
    expect(html).not.toContain("<style>");
    expect(html).toContain(
      `<meta name="format-detection" content="telephone=no, date=no, address=no, email=no, url=no">
<title>Welcome</title>
</head>`,
    );
  });

  test("a list without light, or with an unknown scheme, is refused", () => {
    const unknownScheme = ["light", "sepia"] as unknown as EmailColorScheme[];
    for (const colorSchemes of [["dark"], unknownScheme] as const) {
      expect(() => renderEmail(CONTENT, { colorSchemes })).toThrow(
        new InvalidEmailConfigError(
          "email render: colorSchemes must be empty, or include light and only light, dark",
        ),
      );
    }
  });
});

describe("text wording", () => {
  test("the default writes `label: href` and a --- divider", () => {
    expect(renderEmail(CONTENT).text).toBe(
      "Hello\n\n---\n\nStart: https://example.com/start\n",
    );
  });

  test("link and divider wording follow the options", () => {
    const { text } = renderEmail(CONTENT, {
      text: { link: "{label}\n{href}", divider: "* * *" },
    });
    expect(text).toBe("Hello\n\n* * *\n\nStart\nhttps://example.com/start\n");
  });

  test("a placeholder in the label is not replaced a second time", () => {
    const { text } = renderEmail(
      {
        subject: "s",
        blocks: [{ kind: "button", href: "https://e.com/", label: "{href}" }],
      },
      { text: { link: "{label} <{href}>" } },
    );
    expect(text).toBe("{href} <https://e.com/>\n");
  });

  test("a link wording without {href} is refused", () => {
    expect(() => renderEmail(CONTENT, { text: { link: "{label}" } })).toThrow(
      "email render: text.link must keep {href}, or the text part loses it",
    );
  });

  test("code wording and the separator follow the options; a code without a label stays bare", () => {
    const { text } = renderEmail(
      {
        subject: "s",
        blocks: [
          { kind: "code", code: "482913", label: "Your code" },
          { kind: "code", code: "777" },
        ],
      },
      { text: { code: "{label}: {code}", separator: "\n" } },
    );
    expect(text).toBe("Your code: 482913\n777\n");
  });

  test("a code wording without {code} is refused", () => {
    expect(() => renderEmail(CONTENT, { text: { code: "{label}" } })).toThrow(
      "email render: text.code must keep {code}, or the text part loses it",
    );
  });

  test("an explicit undefined at render keeps the template's wording", async () => {
    const welcome = defineEmailTemplate(() => CONTENT, {
      text: { divider: "~~~" },
    });
    const rendered = await welcome.render(undefined, {
      text: { divider: undefined },
    });
    expect(rendered.text).toBe(
      "Hello\n\n~~~\n\nStart: https://example.com/start\n",
    );
  });

  test("a template merges text wording field by field and passes colorSchemes", async () => {
    const welcome = defineEmailTemplate(() => CONTENT, {
      colorSchemes: ["light"],
      text: { divider: "~~~" },
    });
    const rendered = await welcome.render(undefined, {
      text: { link: "{label} -> {href}" },
    });
    expect(rendered.text).toBe(
      "Hello\n\n~~~\n\nStart -> https://example.com/start\n",
    );
    expect(rendered.html).not.toContain("prefers-color-scheme");
  });
});
