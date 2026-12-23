import { afterEach, describe, expect, test } from "bun:test";
import { cloudflareEmailAdapter } from "../src/adapters/cloudflare";
import { EmailRejectedError, EmailSendError } from "../src/errors";

const CONFIG = {
  accountId: "acct-1",
  apiToken: "secret-token",
  fromAddress: "noreply@example.com",
  fromName: "Example",
};

const MINIMAL_SEND = {
  to: "user@example.com",
  subject: "Your code",
  html: "<p>123456</p>",
};

function captureFetch(response: () => Response) {
  const calls: { url: string; init: RequestInit }[] = [];
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init: init as RequestInit });
    return response();
  }) as typeof fetch;
  return calls;
}

function bodyOf(calls: { init: RequestInit }[]): Record<string, unknown> {
  return JSON.parse(calls[0]?.init.body as string) as Record<string, unknown>;
}

function jsonResponse(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

describe("cloudflareEmailAdapter", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  test("posts to the accounts/{id}/email/sending/send endpoint with a bearer token and the from-as-object body", async () => {
    const calls = captureFetch(() => new Response(null, { status: 200 }));

    await cloudflareEmailAdapter(CONFIG).send(MINIMAL_SEND);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(
      "https://api.cloudflare.com/client/v4/accounts/acct-1/email/sending/send",
    );

    const headers = calls[0]?.init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer secret-token");
    expect(headers["Content-Type"]).toBe("application/json");

    expect(bodyOf(calls)).toEqual({
      from: { address: "noreply@example.com", name: "Example" },
      to: "user@example.com",
      subject: "Your code",
      html: "<p>123456</p>",
    });
  });

  test("omits the from name when none is configured", async () => {
    const calls = captureFetch(() => new Response(null, { status: 200 }));

    await cloudflareEmailAdapter({
      accountId: "acct-1",
      apiToken: "secret-token",
      fromAddress: "noreply@example.com",
    }).send({ to: "a@b.com", subject: "s", html: "<p></p>" });

    expect(bodyOf(calls).from).toEqual({ address: "noreply@example.com" });
  });

  test("carries the text part, and spells replyTo as reply_to on the wire", async () => {
    const calls = captureFetch(() => new Response(null, { status: 200 }));

    await cloudflareEmailAdapter(CONFIG).send({
      ...MINIMAL_SEND,
      text: "123456",
      replyTo: "support@example.com",
    });

    const body = bodyOf(calls);
    expect(body.text).toBe("123456");
    expect(body.reply_to).toBe("support@example.com");
    expect(body.replyTo).toBeUndefined();
  });

  test("carries custom headers verbatim, so RFC 8058 one-click unsubscribe is expressible", async () => {
    const calls = captureFetch(() => new Response(null, { status: 200 }));

    await cloudflareEmailAdapter(CONFIG).send({
      ...MINIMAL_SEND,
      headers: {
        "List-Unsubscribe": "<https://example.com/u>",
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      },
    });

    expect(bodyOf(calls).headers).toEqual({
      "List-Unsubscribe": "<https://example.com/u>",
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    });
  });

  test("omits text, reply_to and headers entirely when not supplied", async () => {
    const calls = captureFetch(() => new Response(null, { status: 200 }));

    await cloudflareEmailAdapter(CONFIG).send(MINIMAL_SEND);

    const body = bodyOf(calls);
    expect(Object.hasOwn(body, "text")).toBe(false);
    expect(Object.hasOwn(body, "reply_to")).toBe(false);
    expect(Object.hasOwn(body, "headers")).toBe(false);
  });

  test("a per-send from overrides the configured sender", async () => {
    const calls = captureFetch(() => new Response(null, { status: 200 }));

    await cloudflareEmailAdapter(CONFIG).send({
      ...MINIMAL_SEND,
      from: { address: "sender@other.example", name: "Other Sender" },
    });

    expect(bodyOf(calls).from).toEqual({
      address: "sender@other.example",
      name: "Other Sender",
    });
  });

  test("a per-send from without a name does not inherit the configured name", async () => {
    const calls = captureFetch(() => new Response(null, { status: 200 }));

    await cloudflareEmailAdapter(CONFIG).send({
      ...MINIMAL_SEND,
      from: { address: "sender@other.example" },
    });

    expect(bodyOf(calls).from).toEqual({ address: "sender@other.example" });
  });

  test("returns the provider message id, which is what delivery events key on", async () => {
    captureFetch(() =>
      jsonResponse({
        success: true,
        result: {
          message_id: "<MVIPfbRoLpDwTsDCczFTvqOzF5ecrQv0BErs@globex.my>",
          delivered: [],
          queued: ["user@example.com"],
          permanent_bounces: [],
        },
      }),
    );

    const result = await cloudflareEmailAdapter(CONFIG).send(MINIMAL_SEND);

    expect(result.messageId).toBe(
      "<MVIPfbRoLpDwTsDCczFTvqOzF5ecrQv0BErs@globex.my>",
    );
  });

  test("returns a null message id for the response shape Cloudflare actually documents", async () => {
    captureFetch(() =>
      jsonResponse({
        success: true,
        errors: [],
        messages: [],
        result: { delivered: ["user@example.com"], permanent_bounces: [] },
      }),
    );

    const result = await cloudflareEmailAdapter(CONFIG).send(MINIMAL_SEND);

    expect(result.messageId).toBeNull();
  });

  test("a body that is not JSON yields a null message id rather than failing an accepted send", async () => {
    captureFetch(() => new Response("not json", { status: 200 }));

    const result = await cloudflareEmailAdapter(CONFIG).send(MINIMAL_SEND);

    expect(result.messageId).toBeNull();
  });

  test("throws EmailRejectedError when the recipient comes back in permanent_bounces, despite a 200", async () => {
    captureFetch(() =>
      jsonResponse({
        success: true,
        result: {
          message_id: "<id@globex.my>",
          delivered: [],
          queued: [],
          permanent_bounces: ["user@example.com"],
        },
      }),
    );

    const sent = cloudflareEmailAdapter(CONFIG).send(MINIMAL_SEND);
    await expect(sent).rejects.toBeInstanceOf(EmailRejectedError);
    const error = await sent.catch((caught: unknown) => caught);
    expect(String(error)).not.toContain("user@example.com");
  });

  test("throws EmailRejectedError when the recipient is absent from delivered, queued and permanent_bounces alike", async () => {
    captureFetch(() =>
      jsonResponse({
        success: true,
        result: { delivered: [], queued: [], permanent_bounces: [] },
      }),
    );

    await expect(
      cloudflareEmailAdapter(CONFIG).send(MINIMAL_SEND),
    ).rejects.toBeInstanceOf(EmailRejectedError);
  });

  test("accepts a recipient match regardless of case", async () => {
    captureFetch(() =>
      jsonResponse({
        success: true,
        result: { delivered: ["USER@EXAMPLE.COM"], queued: [] },
      }),
    );

    const result = await cloudflareEmailAdapter(CONFIG).send(MINIMAL_SEND);

    expect(result.messageId).toBeNull();
  });

  test("throws EmailSendError carrying only the status on a non-ok response", async () => {
    globalThis.fetch = (async () =>
      new Response("this echoes the bearer token back", {
        status: 400,
      })) as unknown as typeof fetch;

    let caught: unknown;
    try {
      await cloudflareEmailAdapter(CONFIG).send(MINIMAL_SEND);
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(EmailSendError);
    const message = (caught as Error).message;
    expect(message).toContain("400");
    expect(message).not.toContain("echoes the bearer token");
  });

  test("never reads the body of a failed response, which can echo the bearer token", async () => {
    let bodyWasRead = false;
    const markRead = async (): Promise<never> => {
      bodyWasRead = true;
      throw new Error("the failed response body must never be read");
    };

    globalThis.fetch = (async () => {
      // Shadowing the two body accessors on a real Response, rather than
      // wrapping it: Response.ok is a prototype getter that rejects a Proxy
      // receiver.
      const response = new Response("secret-token", { status: 500 });
      return Object.assign(response, { json: markRead, text: markRead });
    }) as unknown as typeof fetch;

    await expect(
      cloudflareEmailAdapter(CONFIG).send(MINIMAL_SEND),
    ).rejects.toBeInstanceOf(EmailSendError);
    expect(bodyWasRead).toBe(false);
  });
});
