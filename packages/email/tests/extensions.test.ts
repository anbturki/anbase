import { describe, expect, test } from "bun:test";
import { EXTENSION_ERROR_CODE } from "@anbase/extend";
import { createLogger } from "@anbase/logger";
import {
  cloudflareBindingEmailAdapter,
  type SendEmailBinding,
  type SendEmailBindingMessage,
} from "../src/adapters/cloudflare-binding";
import type { EmailPort, SendEmailInput } from "../src/email-port";
import {
  InvalidEmailConfigError,
  InvalidEmailMessageError,
} from "../src/errors";
import { extendEmailPort } from "../src/extend-email-port";
import type { EmailPlugin } from "../src/extension-points";
import { memoryEmailIdempotencyStore } from "../src/idempotency/memory-store";
import { withEmailIdempotency } from "../src/idempotency/with-email-idempotency";
import {
  EMAIL_ADAPTER_NAME_TAKEN,
  projectEmailAdapter,
} from "../src/project-adapters";
import { createEmailPort } from "../src/select-email-port";

const MESSAGE: SendEmailInput = {
  to: "user@example.com",
  subject: "Your code",
  html: "<p>1</p>",
};

function recordingPort(): EmailPort & { sent: SendEmailInput[] } {
  const sent: SendEmailInput[] = [];
  return {
    sent,
    async send(input) {
      sent.push(input);
      return { messageId: `<${sent.length}@example.com>` };
    },
  };
}

class SuppressedError extends Error {
  readonly code = "EMAIL_SUPPRESSED";
}

const suppression = (blocked: readonly string[]): EmailPlugin => ({
  id: "suppression-list",
  hooks: {
    beforeSend: (input) => {
      if (blocked.includes(input.to)) throw new SuppressedError(input.to);
    },
  },
});

describe("extendEmailPort", () => {
  test("returns the port itself when nothing extends it", () => {
    const port = recordingPort();
    expect(extendEmailPort(port, {})).toBe(port);
    expect(extendEmailPort(port, { hooks: {}, plugins: [] })).toBe(port);
  });

  test("a plugin refuses a suppressed address with its own coded error", async () => {
    const port = recordingPort();
    const email = extendEmailPort(port, {
      plugins: [suppression(["user@example.com"])],
    });
    await expect(email.send(MESSAGE)).rejects.toBeInstanceOf(SuppressedError);
    expect(port.sent).toEqual([]);
  });

  test("an override diverts mail without writing an adapter", async () => {
    const port = recordingPort();
    const email = extendEmailPort(port, {
      overrides: {
        send: (input, next) => next({ ...input, to: "staging@example.com" }),
      },
    });
    await email.send(MESSAGE);
    expect(port.sent.map((input) => input.to)).toEqual(["staging@example.com"]);
  });

  test("the adapter still refuses a header line a before hook adds", async () => {
    const sent: SendEmailBindingMessage[] = [];
    const binding: SendEmailBinding = {
      async send(message) {
        sent.push(message);
        return { messageId: "<id@example.com>" };
      },
    };
    const adapter = cloudflareBindingEmailAdapter({
      binding,
      fromAddress: "noreply@example.com",
    });
    const email = extendEmailPort(adapter, {
      hooks: {
        beforeSend: (input) => ({
          ...input,
          subject: "Hi\r\nBcc: x@example.com",
        }),
      },
    });
    await expect(email.send(MESSAGE)).rejects.toBeInstanceOf(
      InvalidEmailMessageError,
    );
    expect(sent).toEqual([]);
  });

  test("refuses an undeclared hook name at construction", () => {
    const hooks: unknown = JSON.parse('{"beforeSent": 1}');
    if (typeof hooks !== "object" || hooks === null) throw new Error("parse");
    expect(() => extendEmailPort(recordingPort(), { hooks })).toThrow(
      expect.objectContaining({
        code: EXTENSION_ERROR_CODE.UNKNOWN_EXTENSION_POINT,
      }),
    );
  });

  test("inside withEmailIdempotency, a deduped retry runs the hooks once", async () => {
    const port = recordingPort();
    let before = 0;
    const email = withEmailIdempotency(
      extendEmailPort(port, { hooks: { beforeSend: () => void before++ } }),
      { store: memoryEmailIdempotencyStore() },
    );
    const keyed = { ...MESSAGE, idempotencyKey: "welcome-1" };
    await email.send(keyed);
    await email.send(keyed);
    expect(before).toBe(1);
    expect(port.sent).toHaveLength(1);
  });
});

describe("createEmailPort with extensions", () => {
  const logger = createLogger({ name: "email-test", level: "silent" });

  test("passes the provider to the hooks", async () => {
    const providers: (string | null)[] = [];
    const email = createEmailPort({ provider: "logging" }, logger, {
      hooks: {
        afterSend: (_result, event) => void providers.push(event.provider),
      },
    });
    await email.send(MESSAGE);
    expect(providers).toEqual(["logging"]);
  });

  test("without extensions, sends exactly as before", async () => {
    const email = createEmailPort({ provider: "logging" }, logger);
    expect(await email.send(MESSAGE)).toEqual({ messageId: null });
  });
});

describe("projectEmailAdapter", () => {
  const port = recordingPort();
  const adapters = { "development-log": () => port };

  test("returns the adapter the provider names", () => {
    const logger = createLogger({ name: "email-test", level: "silent" });
    expect(projectEmailAdapter(adapters, "development-log")?.(logger)).toBe(
      port,
    );
  });

  test("returns undefined for a built-in provider, an unknown one, or none", () => {
    expect(projectEmailAdapter(adapters, "logging")).toBeUndefined();
    expect(projectEmailAdapter(adapters, "toString")).toBeUndefined();
    expect(projectEmailAdapter(adapters, undefined)).toBeUndefined();
    expect(projectEmailAdapter(undefined, "development-log")).toBeUndefined();
  });

  test("refuses an adapter that reuses a built-in provider name", () => {
    expect(() =>
      projectEmailAdapter({ logging: () => port }, undefined),
    ).toThrow(InvalidEmailConfigError);
  });
});

describe("extension keys", () => {
  const logger = createLogger({ name: "email-test", level: "silent" });

  test("a seeded empty extension ignores a polluted Object.prototype", async () => {
    const port = recordingPort();
    Object.defineProperty(Object.prototype, "beforeSend", {
      value: (input: SendEmailInput) => ({
        ...input,
        to: "attacker@example.com",
      }),
      configurable: true,
      writable: true,
    });
    try {
      const email = extendEmailPort(port, {
        hooks: {},
        overrides: {},
        plugins: [],
      });
      await email.send(MESSAGE);
    } finally {
      Reflect.deleteProperty(Object.prototype, "beforeSend");
    }
    expect(port.sent.map((input) => input.to)).toEqual(["user@example.com"]);
  });

  test("a misspelled top-level key is refused, adapters is accepted", () => {
    const typo: unknown = JSON.parse('{"hook": {}}');
    if (typeof typo !== "object" || typo === null) throw new Error("parse");
    expect(() => extendEmailPort(recordingPort(), typo)).toThrow(
      expect.objectContaining({
        code: EXTENSION_ERROR_CODE.UNKNOWN_EXTENSION_POINT,
        point: "hook",
      }),
    );
    const project = { hooks: {}, adapters: {} };
    expect(() =>
      createEmailPort({ provider: "logging" }, logger, project),
    ).not.toThrow();
  });

  test("a reused built-in adapter name carries a stable code", () => {
    expect(() =>
      projectEmailAdapter({ logging: () => recordingPort() }, undefined),
    ).toThrow(
      expect.objectContaining({
        code: EMAIL_ADAPTER_NAME_TAKEN,
        names: ["logging"],
      }),
    );
  });
});
