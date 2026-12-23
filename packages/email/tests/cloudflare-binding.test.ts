import { describe, expect, test } from "bun:test";
import { createLogger } from "@anbase/logger";
import {
  cloudflareBindingEmailAdapter,
  type SendEmailBinding,
  type SendEmailBindingMessage,
} from "../src/adapters/cloudflare-binding";
import { EmailBindingSendError, InvalidEmailConfigError } from "../src/errors";
import { createRequestScopedEmailPort } from "../src/request-scope";
import { createEmailPort } from "../src/select-email-port";

const SEND = { to: "user@example.com", subject: "Your code", html: "<p>1</p>" };

function recordingBinding(
  result: { messageId?: string } = { messageId: "<id@example.com>" },
) {
  const sent: SendEmailBindingMessage[] = [];
  const binding: SendEmailBinding = {
    async send(message) {
      sent.push(message);
      return result;
    },
  };
  return { binding, sent };
}

class BindingError extends Error {
  readonly code = "E_RECIPIENT_NOT_ALLOWED";
}

describe("cloudflareBindingEmailAdapter", () => {
  test("maps the port onto the binding's builder: email/name sender and camelCase replyTo", async () => {
    const { binding, sent } = recordingBinding();
    const port = cloudflareBindingEmailAdapter({
      binding,
      fromAddress: "noreply@example.com",
      fromName: "Example",
    });

    const result = await port.send({
      ...SEND,
      text: "1",
      replyTo: "support@example.com",
      headers: { "X-Kind": "code" },
    });

    expect(result).toEqual({ messageId: "<id@example.com>" });
    expect(sent).toEqual([
      {
        from: { email: "noreply@example.com", name: "Example" },
        to: "user@example.com",
        subject: "Your code",
        html: "<p>1</p>",
        text: "1",
        replyTo: "support@example.com",
        headers: { "X-Kind": "code" },
      },
    ]);
  });

  test("a sender without a name is a bare address, and a per-send from wins", async () => {
    const { binding, sent } = recordingBinding({});
    const port = cloudflareBindingEmailAdapter({
      binding,
      fromAddress: "noreply@example.com",
    });

    expect(await port.send(SEND)).toEqual({ messageId: null });
    await port.send({
      ...SEND,
      from: { address: "a@other.example", name: "A" },
    });

    expect(sent.map(({ from }) => from)).toEqual([
      "noreply@example.com",
      { email: "a@other.example", name: "A" },
    ]);
  });

  test("rethrows only the binding's code, never its message", async () => {
    const port = cloudflareBindingEmailAdapter({
      fromAddress: "noreply@example.com",
      binding: {
        async send() {
          throw new BindingError("email to user@example.com not allowed");
        },
      },
    });

    const sent = port.send(SEND);
    await expect(sent).rejects.toBeInstanceOf(EmailBindingSendError);
    await expect(sent).rejects.toMatchObject({
      code: "E_RECIPIENT_NOT_ALLOWED",
    });
    const error = await sent.catch((caught: unknown) => caught);
    expect(String(error)).not.toContain("user@example.com");
  });

  test("an error without a code reports it as unknown", async () => {
    const port = cloudflareBindingEmailAdapter({
      fromAddress: "noreply@example.com",
      binding: {
        async send() {
          throw new Error("local simulator failure");
        },
      },
    });

    await expect(port.send(SEND)).rejects.toMatchObject({ code: undefined });
  });

  test("refuses an empty from address at construction", () => {
    const { binding } = recordingBinding();
    expect(() =>
      cloudflareBindingEmailAdapter({ binding, fromAddress: "" }),
    ).toThrow(InvalidEmailConfigError);
  });

  test("createEmailPort selects it for cloudflare-binding", async () => {
    const { binding, sent } = recordingBinding();
    const port = createEmailPort(
      {
        provider: "cloudflare-binding",
        config: { binding, fromAddress: "noreply@example.com" },
      },
      createLogger({ name: "test", level: "silent" }),
    );

    await port.send(SEND);
    expect(sent).toHaveLength(1);
  });
});

describe("createRequestScopedEmailPort", () => {
  test("sends through the scoped port inside runWithPort and the lazy fallback outside", async () => {
    const scopedBinding = recordingBinding();
    const fallbackBinding = recordingBinding();
    let fallbacksBuilt = 0;
    const scoped = createRequestScopedEmailPort({
      fallback: () => {
        fallbacksBuilt += 1;
        return cloudflareBindingEmailAdapter({
          binding: fallbackBinding.binding,
          fromAddress: "fallback@example.com",
        });
      },
    });
    const requestPort = cloudflareBindingEmailAdapter({
      binding: scopedBinding.binding,
      fromAddress: "request@example.com",
    });

    expect(fallbacksBuilt).toBe(0);
    await scoped.runWithPort(requestPort, async () => {
      await Promise.resolve();
      await scoped.port.send(SEND);
    });
    await scoped.port.send(SEND);
    await scoped.port.send(SEND);

    expect(scopedBinding.sent).toHaveLength(1);
    expect(fallbackBinding.sent).toHaveLength(2);
    expect(fallbacksBuilt).toBe(1);
  });
});
