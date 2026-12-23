import { afterEach, describe, expect, test } from "bun:test";
import { cloudflareEmailAdapter } from "../src/adapters/cloudflare";
import {
  cloudflareBindingEmailAdapter,
  type SendEmailBinding,
} from "../src/adapters/cloudflare-binding";
import type { EmailPort } from "../src/email-port";
import {
  InvalidEmailConfigError,
  InvalidEmailMessageError,
} from "../src/errors";

const CONFIG = {
  accountId: "acct-1",
  apiToken: "secret-token",
  fromAddress: "noreply@example.com",
};

const SEND = { to: "user@example.com", subject: "s", html: "<p></p>" };

describe("per-send options", () => {
  const originalFetch = globalThis.fetch;
  const originalTimeout = AbortSignal.timeout;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    AbortSignal.timeout = originalTimeout;
  });

  function recordDelays(): number[] {
    const delays: number[] = [];
    AbortSignal.timeout = (delay: number) => {
      delays.push(delay);
      return originalTimeout.call(AbortSignal, delay);
    };
    globalThis.fetch = Object.assign(
      async () => new Response(null, { status: 200 }),
      { preconnect: originalFetch.preconnect },
    );
    return delays;
  }

  test("a send's timeoutMs wins over the adapter's for that send only", async () => {
    const delays = recordDelays();
    const port = cloudflareEmailAdapter({ ...CONFIG, timeoutMs: 8_000 });

    await port.send({ ...SEND, timeoutMs: 2_500 });
    await port.send(SEND);

    expect(delays).toEqual([2_500, 8_000]);
  });

  test("a send's timeoutMs that is not a positive whole number is refused", async () => {
    recordDelays();
    await expect(
      cloudflareEmailAdapter(CONFIG).send({ ...SEND, timeoutMs: 0 }),
    ).rejects.toBeInstanceOf(InvalidEmailConfigError);
  });
});

describe("header values", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  const binding: SendEmailBinding = {
    send: async () => ({ messageId: "id" }),
  };
  const ports: [string, () => EmailPort][] = [
    ["cloudflare", () => cloudflareEmailAdapter(CONFIG)],
    [
      "cloudflare-binding",
      () =>
        cloudflareBindingEmailAdapter({
          binding,
          fromAddress: "noreply@example.com",
        }),
    ],
  ];

  for (const [name, build] of ports) {
    test(`${name}: a line break in the subject or the sender name is refused before sending`, async () => {
      let sent = 0;
      globalThis.fetch = Object.assign(
        async () => {
          sent += 1;
          return new Response(null, { status: 200 });
        },
        { preconnect: fetch.preconnect },
      );
      const port = build();

      await expect(
        port.send({ ...SEND, subject: "Hi\r\nBcc: x@example.com" }),
      ).rejects.toBeInstanceOf(InvalidEmailMessageError);
      await expect(
        port.send({
          ...SEND,
          from: { address: "a@example.com", name: "A\nB" },
        }),
      ).rejects.toThrow("email from.name must not contain a line break");
      expect(sent).toBe(0);
    });
  }

  test("the configured sender name is checked too", async () => {
    const port = cloudflareBindingEmailAdapter({
      binding,
      fromAddress: "noreply@example.com",
      fromName: "Team\r\nX-Evil: 1",
    });
    await expect(port.send(SEND)).rejects.toBeInstanceOf(
      InvalidEmailMessageError,
    );
  });
});
