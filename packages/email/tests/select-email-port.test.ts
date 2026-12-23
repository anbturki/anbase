import { afterEach, describe, expect, test } from "bun:test";
import { createLogger } from "@anbase/logger";
import { createEmailPort } from "../src/select-email-port";

function capturingLogger() {
  const lines: string[] = [];
  const logger = createLogger({
    name: "test",
    destination: { write: (chunk: string) => lines.push(chunk) },
  });
  return { logger, lines };
}

describe("createEmailPort", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  test("selects the cloudflare adapter and sends over fetch", async () => {
    const calls: { url: string }[] = [];
    globalThis.fetch = (async (url: string) => {
      calls.push({ url });
      return new Response(null, { status: 200 });
    }) as typeof fetch;

    const { logger } = capturingLogger();
    const port = createEmailPort(
      {
        provider: "cloudflare",
        config: {
          accountId: "acct-1",
          apiToken: "secret-token",
          fromAddress: "noreply@example.com",
        },
      },
      logger,
    );

    await port.send({ to: "a@b.com", subject: "s", html: "<p></p>" });

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toContain("acct-1");
  });

  test("selects the logging adapter and never calls fetch", async () => {
    let fetchCalled = false;
    globalThis.fetch = (async () => {
      fetchCalled = true;
      return new Response(null, { status: 200 });
    }) as unknown as typeof fetch;

    const { logger, lines } = capturingLogger();
    const port = createEmailPort({ provider: "logging" }, logger);

    await port.send({ to: "a@b.com", subject: "s", html: "<p></p>" });

    expect(fetchCalled).toBe(false);
    expect(lines).toHaveLength(1);
  });
});
