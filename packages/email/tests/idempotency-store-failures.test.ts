import { describe, expect, test } from "bun:test";
import type { EmailPort, SendEmailInput } from "../src/email-port";
import { EmailSendError, EmailTimeoutError } from "../src/errors";
import type { EmailIdempotencyStore } from "../src/idempotency/idempotency-store";
import { memoryEmailIdempotencyStore } from "../src/idempotency/memory-store";
import { emailSendCause, ignoreRecordError } from "../src/idempotency/settle";
import { withEmailIdempotency } from "../src/idempotency/with-email-idempotency";

const MESSAGE: SendEmailInput = {
  to: "user@example.com",
  subject: "Your digest",
  html: "<p>3 updates</p>",
  idempotencyKey: "notification-42:email",
};

const STORE_DOWN = new Error("store down");

function failingAfterClaim(): EmailIdempotencyStore {
  const store = memoryEmailIdempotencyStore();
  return {
    claim: store.claim,
    put: async () => {
      throw STORE_DOWN;
    },
    release: async () => {
      throw STORE_DOWN;
    },
  };
}

function failingPort(error: Error): EmailPort {
  return {
    async send() {
      throw error;
    },
  };
}

describe("withEmailIdempotency store failures", () => {
  for (const sendError of [new EmailSendError(400), new EmailTimeoutError(5)]) {
    test(`a store failure after ${sendError.name} keeps the provider error first`, async () => {
      const email = withEmailIdempotency(failingPort(sendError), {
        store: failingAfterClaim(),
      });

      const caught = await email.send(MESSAGE).catch((error: unknown) => error);

      expect(caught).toBeInstanceOf(AggregateError);
      if (!(caught instanceof AggregateError)) return;
      expect(caught.errors).toEqual([sendError, STORE_DOWN]);
    });
  }

  test("a send that succeeded still resolves when its record cannot be written, and reports it", async () => {
    const reported: [unknown, string][] = [];
    const email = withEmailIdempotency(
      { send: async () => ({ messageId: "<m@example.com>" }) },
      {
        store: failingAfterClaim(),
        onRecordError: (error, key) => reported.push([error, key]),
      },
    );

    expect(await email.send(MESSAGE)).toEqual({ messageId: "<m@example.com>" });
    expect(reported).toEqual([
      [STORE_DOWN, "email-idempotency:notification-42:email"],
    ]);
  });

  test("a throwing onRecordError never rejects a send that went out", async () => {
    const email = withEmailIdempotency(
      { send: async () => ({ messageId: "<m@example.com>" }) },
      {
        store: failingAfterClaim(),
        onRecordError: () => {
          throw new Error("reporter down");
        },
      },
    );

    expect(await email.send(MESSAGE)).toEqual({ messageId: "<m@example.com>" });
  });

  test("a throwing isNotSent is not reported as a store failure", async () => {
    const judgement = new Error("judgement failed");
    const email = withEmailIdempotency(failingPort(new EmailSendError(400)), {
      store: memoryEmailIdempotencyStore(),
      isNotSent: () => {
        throw judgement;
      },
    });

    await expect(email.send(MESSAGE)).rejects.toBe(judgement);
  });

  test("emailSendCause unwraps the provider's error", () => {
    const provider = new EmailSendError(400);
    expect(emailSendCause(new AggregateError([provider, STORE_DOWN]))).toBe(
      provider,
    );
    expect(emailSendCause(provider)).toBe(provider);
  });

  test("ignoreRecordError is the default and returns nothing", () => {
    expect(ignoreRecordError(STORE_DOWN, "k")).toBeUndefined();
  });
});

describe("withEmailIdempotency pending lease", () => {
  function stuck() {
    let clock = 1_000;
    const store = memoryEmailIdempotencyStore();
    const hung: EmailPort = { send: () => new Promise(() => {}) };
    const options = { store, now: () => clock, pendingTtlMs: 60_000 };
    return {
      first: withEmailIdempotency(hung, options),
      retry: withEmailIdempotency(hung, options),
      advance: (ms: number) => {
        clock += ms;
      },
    };
  }

  test("a pending key reads in-progress inside pendingTtlMs, then outcome-unknown", async () => {
    const { first, retry, advance } = stuck();
    void first.send(MESSAGE);
    await new Promise((resolve) => setTimeout(resolve, 0));

    advance(59_999);
    await expect(retry.send(MESSAGE)).rejects.toMatchObject({
      reason: "in-progress",
    });
    advance(1);
    await expect(retry.send(MESSAGE)).rejects.toMatchObject({
      reason: "outcome-unknown",
    });
  });

  test("pendingTtlMs defaults to five minutes", async () => {
    let clock = 0;
    const store = memoryEmailIdempotencyStore();
    const hung: EmailPort = { send: () => new Promise(() => {}) };
    const email = withEmailIdempotency(hung, { store, now: () => clock });
    void email.send(MESSAGE);
    await new Promise((resolve) => setTimeout(resolve, 0));

    clock = 5 * 60 * 1000 - 1;
    await expect(email.send(MESSAGE)).rejects.toMatchObject({
      reason: "in-progress",
    });
    clock += 1;
    await expect(email.send(MESSAGE)).rejects.toMatchObject({
      reason: "outcome-unknown",
    });
  });
});
