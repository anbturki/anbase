import { afterEach, describe, expect, test } from "bun:test";
import {
  CLOUDFLARE_EMAIL_DEFAULTS,
  cloudflareEmailAdapter,
} from "../src/adapters/cloudflare";
import {
  EmailSendError,
  EmailTimeoutError,
  InvalidEmailConfigError,
} from "../src/errors";

const CONFIG = {
  accountId: "acct-1",
  apiToken: "secret-token",
  fromAddress: "noreply@example.com",
};

const SEND = { to: "user@example.com", subject: "s", html: "<p></p>" };

interface Call {
  url: string;
  signal: AbortSignal | null | undefined;
}

function recordFetch(
  respond: (signal: AbortSignal | null | undefined) => Promise<Response>,
) {
  const calls: Call[] = [];
  globalThis.fetch = Object.assign(
    async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), signal: init?.signal });
      return respond(init?.signal);
    },
    { preconnect: fetch.preconnect },
  );
  return calls;
}

function neverAnswers(
  signal: AbortSignal | null | undefined,
): Promise<Response> {
  return new Promise((_, reject) => {
    if (!signal) reject(new Error("the send carried no timeout signal"));
    signal?.addEventListener("abort", () => reject(signal.reason));
  });
}

describe("cloudflareEmailAdapter config", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  test("refuses empty credentials at construction, naming each empty field", () => {
    expect(() =>
      cloudflareEmailAdapter({ ...CONFIG, apiToken: "", accountId: " " }),
    ).toThrow(
      new InvalidEmailConfigError(
        "cloudflareEmailAdapter: accountId, apiToken must not be empty",
      ),
    );
    expect(() =>
      cloudflareEmailAdapter({ ...CONFIG, fromAddress: "" }),
    ).toThrow(InvalidEmailConfigError);
  });

  test("refuses a timeout that is not a positive whole number", () => {
    for (const timeoutMs of [0, -1, 1.5, Number.NaN]) {
      expect(() => cloudflareEmailAdapter({ ...CONFIG, timeoutMs })).toThrow(
        InvalidEmailConfigError,
      );
    }
  });

  test("defaults to a 10 second timeout on every send", async () => {
    const calls = recordFetch(async () => new Response(null, { status: 200 }));
    const timeout = AbortSignal.timeout;
    const delays: number[] = [];
    AbortSignal.timeout = (delay: number) => {
      delays.push(delay);
      return timeout.call(AbortSignal, delay);
    };
    try {
      await cloudflareEmailAdapter(CONFIG).send(SEND);
    } finally {
      AbortSignal.timeout = timeout;
    }
    expect(CLOUDFLARE_EMAIL_DEFAULTS.timeoutMs).toBe(10_000);
    expect(delays).toEqual([10_000]);
    expect(calls[0]?.signal).toBeInstanceOf(AbortSignal);
  });

  test("a provider that never answers throws EmailTimeoutError after timeoutMs", async () => {
    recordFetch(neverAnswers);
    const started = performance.now();

    const sent = cloudflareEmailAdapter({ ...CONFIG, timeoutMs: 20 }).send(
      SEND,
    );

    await expect(sent).rejects.toBeInstanceOf(EmailTimeoutError);
    await expect(sent).rejects.toMatchObject({ timeoutMs: 20 });
    expect(performance.now() - started).toBeLessThan(1_000);
  });

  test("other failures pass through unchanged", async () => {
    const offline = new TypeError("network down");
    recordFetch(async () => {
      throw offline;
    });

    await expect(cloudflareEmailAdapter(CONFIG).send(SEND)).rejects.toBe(
      offline,
    );
  });

  test("apiBaseUrl replaces the Cloudflare API root and the account id is encoded", async () => {
    const calls = recordFetch(async () => new Response(null, { status: 200 }));

    await cloudflareEmailAdapter({
      ...CONFIG,
      accountId: "../zones",
      apiBaseUrl: "http://127.0.0.1:9/cf",
    }).send(SEND);

    expect(calls[0]?.url).toBe(
      "http://127.0.0.1:9/cf/accounts/..%2Fzones/email/sending/send",
    );
  });

  test("EmailSendError carries the status as a field", async () => {
    recordFetch(async () => new Response(null, { status: 429 }));

    await expect(
      cloudflareEmailAdapter(CONFIG).send(SEND),
    ).rejects.toMatchObject({ status: 429 });
    await expect(
      cloudflareEmailAdapter(CONFIG).send(SEND),
    ).rejects.toBeInstanceOf(EmailSendError);
  });
});
