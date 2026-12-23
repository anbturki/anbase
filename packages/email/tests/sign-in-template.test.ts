import { describe, expect, test } from "bun:test";
import {
  InvalidEmailLinkError,
  InvalidEmailMessageError,
  SIGN_IN_EMAIL_MESSAGES_AR,
  signInEmailTemplate,
} from "../src";

const LINK = "https://example.com/auth/sign-in-link?token=t1&callbackURL=%2F";
const template = signInEmailTemplate({ appName: "Example" });

describe("signInEmailTemplate", () => {
  test("carries the code and the sign-in button in one message, in both parts", async () => {
    const message = await template.render({
      code: "482913",
      link: LINK,
      expiresInSeconds: 600,
    });
    expect(message.subject).toBe("Sign in to Example");
    const parts = [
      "Sign in to Example",
      "Enter this code to sign in:\n482913",
      "Or sign in with the button below.",
      `Sign in: ${LINK}`,
      "This expires in 10 minutes and works once.",
      "If you did not ask to sign in to Example, you can ignore this email.",
    ];
    expect(message.text).toBe(`${parts.join("\n\n")}\n`);
    expect(message.html).toContain(">482913</p>");
    expect(message.html).toContain(
      'href="https://example.com/auth/sign-in-link?token=t1&amp;callbackURL=%2F"',
    );
    expect(message.html).toContain(
      "Your sign-in details for Example. They expire in 10 minutes.",
    );
  });

  test("a code alone or a link alone leaves the other part out", async () => {
    const code = await template.render({
      code: "111222",
      expiresInSeconds: 300,
    });
    expect(code.text).not.toContain("Sign in:");
    expect(code.text).toContain("This expires in 5 minutes");
    const link = await template.render({ link: LINK, expiresInSeconds: 90 });
    expect(link.text).toContain("Use the button below to sign in.");
    expect(link.text).not.toContain("Enter this code");
    expect(link.text).toContain("This expires in 2 minutes");
  });

  test("codeInSubject names the code in the subject; messages and locale replace the copy", async () => {
    const withCode = signInEmailTemplate({
      appName: "Example",
      codeInSubject: true,
    });
    const subject = (
      await withCode.render({ code: "482913", expiresInSeconds: 600 })
    ).subject;
    expect(subject).toBe("482913 is your Example sign-in code");

    const arabic = signInEmailTemplate({
      appName: "مثال",
      messages: SIGN_IN_EMAIL_MESSAGES_AR,
      locale: { lang: "ar", dir: "rtl" },
    });
    const message = await arabic.render({ link: LINK, expiresInSeconds: 600 });
    expect(message.subject).toBe("تسجيل الدخول إلى مثال");
    expect(message.html).toContain('<html lang="ar" dir="rtl"');

    const edited = signInEmailTemplate({
      appName: "Example",
      messages: { button: "Continue to {app}" },
    });
    const text = (await edited.render({ link: LINK, expiresInSeconds: 60 }))
      .text;
    expect(text).toContain(`Continue to Example: ${LINK}`);
  });

  test("an app name holding a placeholder is not filled a second time", async () => {
    const odd = signInEmailTemplate({ appName: "{code}" });
    const message = await odd.render({ code: "9", expiresInSeconds: 60 });
    expect(message.subject).toBe("Sign in to {code}");
  });

  test("refuses a message with neither part, a bad expiry, or a javascript: link", async () => {
    await expect(template.render({ expiresInSeconds: 60 })).rejects.toThrow(
      InvalidEmailMessageError,
    );
    await expect(
      template.render({ code: "1", expiresInSeconds: 0 }),
    ).rejects.toThrow("expiresInSeconds must be a positive whole number");
    await expect(
      template.render({ link: "javascript:alert(1)", expiresInSeconds: 60 }),
    ).rejects.toThrow(InvalidEmailLinkError);
  });
});
