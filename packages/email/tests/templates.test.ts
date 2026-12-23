import { describe, expect, test } from "bun:test";
import { InvalidEmailConfigError, InvalidEmailLinkError } from "../src/errors";
import type { EmailContent } from "../src/templates/email-template";
import { escapeHtml } from "../src/templates/escape";
import {
  defineEmailTemplate,
  renderEmail,
} from "../src/templates/render-email";
import { DEFAULT_EMAIL_THEME } from "../src/templates/theme";

const SIGN_IN: EmailContent = {
  subject: "Sign in to Example",
  preheader: "Your code is 482913",
  blocks: [
    { kind: "heading", text: "Sign in to Example" },
    { kind: "paragraph", text: "Enter this code, or use the button." },
    { kind: "code", code: "482913", label: "Your code" },
    {
      kind: "button",
      href: "https://example.com/auth/sign-in-link?token=a&b=1",
      label: "Sign in",
    },
    { kind: "note", text: "It expires in 10 minutes." },
  ],
  footer: "You got this because someone asked to sign in as you.",
};

describe("renderEmail", () => {
  test("renders a code and a sign-in button in one message, in both parts", () => {
    const { subject, html, text } = renderEmail(SIGN_IN);

    expect(subject).toBe("Sign in to Example");
    expect(html).toContain('dir="ltr" style="margin:0 0 16px;padding:16px');
    expect(html).toContain(">482913</p>");
    expect(html).toContain(
      'href="https://example.com/auth/sign-in-link?token=a&amp;b=1"',
    );
    const paragraphs = [
      "Sign in to Example",
      "Enter this code, or use the button.",
      "Your code\n482913",
      "Sign in: https://example.com/auth/sign-in-link?token=a&b=1",
      "It expires in 10 minutes.",
      "You got this because someone asked to sign in as you.",
    ];
    expect(text).toBe(`${paragraphs.join("\n\n")}\n`);
  });

  test("the text part carries no markup, and the preheader stays out of it", () => {
    const { text } = renderEmail(SIGN_IN);
    expect(text).not.toMatch(/[<>]/);
    expect(text).not.toContain("Your code is 482913");
  });

  test("escapes every string, attributes included", () => {
    const hostile = '<script>alert("x")</script>';
    const { html } = renderEmail({
      subject: hostile,
      preheader: hostile,
      footer: hostile,
      blocks: [
        { kind: "heading", text: hostile },
        { kind: "paragraph", text: hostile },
        { kind: "code", code: hostile, label: hostile },
        { kind: "note", text: hostile },
        { kind: "button", href: 'https://example.com/"><img', label: hostile },
      ],
    });

    expect(html).not.toContain("<script>");
    expect(html).not.toContain('"><img');
    expect(html).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
    expect(escapeHtml(`&<>"'`)).toBe("&amp;&lt;&gt;&quot;&#39;");
  });

  test("only the html block is passed through as it is", () => {
    const { html, text } = renderEmail({
      subject: "s",
      blocks: [{ kind: "html", html: "<b>trusted</b>", text: "trusted" }],
    });
    expect(html).toContain("<b>trusted</b>");
    expect(text).toBe("trusted\n");
  });

  for (const href of [
    "javascript:alert(1)",
    "data:text/html,x",
    "/auth/sign-in-link",
    "not a url",
  ]) {
    test(`refuses a button linking to ${href}`, () => {
      expect(() =>
        renderEmail({
          subject: "s",
          blocks: [{ kind: "button", href, label: "Go" }],
        }),
      ).toThrow(InvalidEmailLinkError);
    });
  }

  test("linkProtocols narrows the schemes a button may use", () => {
    const content: EmailContent = {
      subject: "s",
      blocks: [
        { kind: "button", href: "http://localhost:3000/x", label: "Go" },
      ],
    };
    expect(() => renderEmail(content)).not.toThrow();
    expect(() => renderEmail(content, { linkProtocols: ["https:"] })).toThrow(
      InvalidEmailLinkError,
    );
  });

  test("defaults to lang en, ltr, and a dark-mode stylesheet", () => {
    const { html } = renderEmail(SIGN_IN);
    expect(html).toStartWith('<!doctype html>\n<html lang="en" dir="ltr">');
    expect(html).toContain('<meta name="color-scheme" content="light dark">');
    expect(html).toContain("@media (prefers-color-scheme: dark)");
    expect(html).toContain(
      `.em-card { background: ${DEFAULT_EMAIL_THEME.darkColors.surface} !important;`,
    );
    expect(html).toContain('role="article" aria-roledescription="email"');
    expect(html).toContain("text-align:left");
    expect(html).not.toContain("<img");
  });

  test("an rtl locale sets lang and dir on the document and the article, and aligns right", () => {
    const { html } = renderEmail(SIGN_IN, {
      locale: { lang: "ar", dir: "rtl" },
    });
    expect(html).toContain('<html lang="ar" dir="rtl">');
    expect(html).toContain('lang="ar" dir="rtl" style="font-family:');
    expect(html).toContain("text-align:right");
    expect(html).toContain('<p class="em-code" dir="ltr"');
  });

  test("refuses a direction outside EMAIL_DIRECTIONS", () => {
    // What a JavaScript caller or a parsed config can pass at runtime.
    const locale = Object.assign(
      { lang: "en", dir: "ltr" as const },
      { dir: "auto" },
    );
    expect(() => renderEmail(SIGN_IN, { locale })).toThrow(
      InvalidEmailConfigError,
    );
  });

  test("theme overrides replace single values and keep the rest", () => {
    const { html } = renderEmail(SIGN_IN, {
      theme: { radius: "12px", colors: { accent: "#123456" } },
    });
    expect(html).toContain("border-radius:12px;background:#123456");
    expect(html).toContain(`background:${DEFAULT_EMAIL_THEME.colors.surface}`);
  });

  test("a theme value that could close a style is refused", () => {
    expect(() =>
      renderEmail(SIGN_IN, {
        theme: { colors: { accent: "red;}</style><script>" } },
      }),
    ).toThrow(InvalidEmailConfigError);
  });

  test("the preheader is hidden and padded, and absent when not given", () => {
    const { html } = renderEmail(SIGN_IN);
    expect(html).toContain(
      '<div style="display:none;overflow:hidden;line-height:1px;opacity:0;max-height:0;max-width:0">Your code is 482913 ',
    );
    const { preheader: _preheader, ...plain } = SIGN_IN;
    expect(renderEmail(plain).html).not.toContain("display:none");
  });
});

describe("defineEmailTemplate", () => {
  const signIn = defineEmailTemplate(
    (props: { code: string; link: string }, locale): EmailContent => ({
      subject: locale.lang === "ar" ? "تسجيل الدخول" : "Sign in",
      blocks: [
        { kind: "code", code: props.code },
        { kind: "button", href: props.link, label: "Sign in" },
      ],
    }),
    { theme: { radius: "0px" } },
  );

  test("renders its props through renderEmail with its options", async () => {
    const rendered = await signIn.render({
      code: "123456",
      link: "https://example.com/l",
    });
    expect(rendered.subject).toBe("Sign in");
    expect(rendered.html).toContain("border-radius:0px");
    expect(rendered.text).toBe("123456\n\nSign in: https://example.com/l\n");
  });

  test("passes the locale to the builder and the layout", async () => {
    const rendered = await signIn.render(
      { code: "1", link: "https://example.com/l" },
      { locale: { lang: "ar", dir: "rtl" } },
    );
    expect(rendered.subject).toBe("تسجيل الدخول");
    expect(rendered.html).toContain('<html lang="ar" dir="rtl">');
  });

  test("render options win over define-time ones, the theme field by field", async () => {
    const branded = defineEmailTemplate(
      (props: { link: string }): EmailContent => ({
        subject: "s",
        blocks: [{ kind: "button", href: props.link, label: "Go" }],
      }),
      {
        theme: { radius: "0px", colors: { accent: "#111111" } },
        linkProtocols: ["https"],
      },
    );

    const rendered = await branded.render(
      { link: "http://localhost:3900/x" },
      { theme: { colors: { accentText: "#222222" } }, linkProtocols: ["http"] },
    );

    expect(rendered.html).toContain("border-radius:0px;background:#111111");
    expect(rendered.html).toContain("color:#222222");
    await expect(
      branded.render({ link: "http://localhost:3900/x" }),
    ).rejects.toBeInstanceOf(InvalidEmailLinkError);
  });
});

describe("renderEmail link normalisation", () => {
  test("the html and the text part carry the same parsed URL, so a newline cannot plant a second link", () => {
    const { html, text } = renderEmail({
      subject: "s",
      blocks: [
        {
          kind: "button",
          href: "https://example.com/\nhttps://phish.example/login",
          label: "Sign in",
        },
      ],
    });
    const parsed = "https://example.com/https://phish.example/login";
    expect(html).toContain(`href="${parsed}"`);
    expect(text).toBe(`Sign in: ${parsed}\n`);
  });
});

describe("renderEmail links and preheader", () => {
  test("linkProtocols entries are lowercased and given their colon", () => {
    const content: EmailContent = {
      subject: "s",
      blocks: [
        { kind: "button", href: "http://localhost:3900/x", label: "Go" },
      ],
    };
    expect(() =>
      renderEmail(content, { linkProtocols: ["HTTP"] }),
    ).not.toThrow();
    expect(() => renderEmail(content, { linkProtocols: ["https:"] })).toThrow(
      InvalidEmailLinkError,
    );
  });

  test("a linkProtocols entry that is not a scheme is refused", () => {
    expect(() => renderEmail(SIGN_IN, { linkProtocols: ["https://"] })).toThrow(
      InvalidEmailConfigError,
    );
  });

  test("a button link is written as the URL parser serialises it", () => {
    const { html } = renderEmail({
      subject: "s",
      blocks: [
        { kind: "button", href: "HTTPS://Example.COM/a b?x=1", label: "Go" },
      ],
    });
    expect(html).toContain('href="https://example.com/a%20b?x=1"');
  });

  test("the preheader is cut at 200 code points, never inside a surrogate pair", () => {
    const { html } = renderEmail({
      ...SIGN_IN,
      preheader: `${"a".repeat(199)}😀😀`,
    });
    expect(html).toContain(`${"a".repeat(199)}😀</div>`);
  });
});
