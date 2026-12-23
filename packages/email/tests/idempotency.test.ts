import { describe, expect, test } from "bun:test";
import { memoryCache } from "@anbase/cache";
import type { EmailPort, SendEmailInput } from "../src/email-port";
import {
  EmailBindingSendError,
  EmailSendError,
  EmailTimeoutError,
} from "../src/errors";
import { cacheEmailIdempotencyStore } from "../src/idempotency/cache-store";
import { EmailIdempotencyError } from "../src/idempotency/idempotency-error";
import type { EmailIdempotencyRecord } from "../src/idempotency/idempotency-store";
import { memoryEmailIdempotencyStore } from "../src/idempotency/memory-store";
import { withEmailIdempotency } from "../src/idempotency/with-email-idempotency";

const MESSAGE: SendEmailInput = {
  to: "user@example.com",
  subject: "Your digest",
  html: "<p>3 updates</p>",
  idempotencyKey: "notification-42:email",
};

function countingPort(
  fail?: () => Error | undefined,
): EmailPort & { calls: number } {
  const port = {
    calls: 0,
    async send() {
      port.calls += 1;
      const error = fail?.();
      if (error) throw error;
      return { messageId: `<m${port.calls}@example.com>` };
    },
  };
  return port;
}

describe("withEmailIdempotency", () => {
  test("a repeat with the same key returns the first result without sending again", async () => {
    const port = countingPort();
    const email = withEmailIdempotency(port, {
      store: memoryEmailIdempotencyStore(),
    });

    const first = await email.send(MESSAGE);
    const second = await email.send(MESSAGE);

    expect(first).toEqual({ messageId: "<m1@example.com>" });
    expect(second).toEqual(first);
    expect(port.calls).toBe(1);
  });

  test("a send without a key is never deduped", async () => {
    const port = countingPort();
    const email = withEmailIdempotency(port, {
      store: memoryEmailIdempotencyStore(),
    });
    const { idempotencyKey: _key, ...unkeyed } = MESSAGE;

    await email.send(unkeyed);
    await email.send(unkeyed);

    expect(port.calls).toBe(2);
  });

  test("the key used for a different message is refused", async () => {
    const email = withEmailIdempotency(countingPort(), {
      store: memoryEmailIdempotencyStore(),
    });
    await email.send(MESSAGE);

    await expect(
      email.send({ ...MESSAGE, subject: "Something else" }),
    ).rejects.toMatchObject({ reason: "payload-mismatch" });
  });

  test("a concurrent send with the same key is refused while the first runs", async () => {
    const waiting: (() => void)[] = [];
    const finish = () => {
      for (const resolve of waiting) resolve();
    };
    const slow: EmailPort = {
      send: () =>
        new Promise((resolve) => {
          waiting.push(() => resolve({ messageId: null }));
        }),
    };
    const email = withEmailIdempotency(slow, {
      store: memoryEmailIdempotencyStore(),
    });

    const first = email.send(MESSAGE);
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await expect(email.send(MESSAGE)).rejects.toMatchObject({
      reason: "in-progress",
    });
    finish();
    await first;
  });

  test("a failure that proves nothing was sent frees the key for a retry", async () => {
    let attempt = 0;
    const port = countingPort(() => {
      attempt += 1;
      return attempt === 1 ? new EmailSendError(429) : undefined;
    });
    const email = withEmailIdempotency(port, {
      store: memoryEmailIdempotencyStore(),
    });

    await expect(email.send(MESSAGE)).rejects.toBeInstanceOf(EmailSendError);
    expect(await email.send(MESSAGE)).toEqual({
      messageId: "<m2@example.com>",
    });
  });

  for (const [label, error] of [
    ["a timeout", new EmailTimeoutError(10)],
    ["a 503", new EmailSendError(503)],
    ["a network error", new TypeError("network down")],
    ["an uncoded binding error", new EmailBindingSendError(undefined)],
    [
      "E_INTERNAL_SERVER_ERROR",
      new EmailBindingSendError("E_INTERNAL_SERVER_ERROR"),
    ],
    ["E_DELIVERY_FAILED", new EmailBindingSendError("E_DELIVERY_FAILED")],
    ["an unlisted binding code", new EmailBindingSendError("E_SOMETHING_NEW")],
  ] as const) {
    test(`${label} leaves the outcome unknown, so a retry is refused`, async () => {
      const port = countingPort(() => error);
      const email = withEmailIdempotency(port, {
        store: memoryEmailIdempotencyStore(),
      });

      await expect(email.send(MESSAGE)).rejects.toBe(error);
      await expect(email.send(MESSAGE)).rejects.toMatchObject({
        reason: "outcome-unknown",
      });
      expect(port.calls).toBe(1);
    });
  }

  test("a binding code Cloudflare documents as refused frees the key", async () => {
    let attempt = 0;
    const port = countingPort(() => {
      attempt += 1;
      if (attempt > 1) return undefined;
      return new EmailBindingSendError("E_RECIPIENT_NOT_ALLOWED");
    });
    const email = withEmailIdempotency(port, {
      store: memoryEmailIdempotencyStore(),
    });

    await expect(email.send(MESSAGE)).rejects.toBeInstanceOf(
      EmailBindingSendError,
    );
    await email.send(MESSAGE);
    expect(port.calls).toBe(2);
  });

  test("isNotSent replaces the default judgement", async () => {
    const port = countingPort(() => new EmailTimeoutError(10));
    const email = withEmailIdempotency(port, {
      store: memoryEmailIdempotencyStore(),
      isNotSent: () => true,
    });

    await expect(email.send(MESSAGE)).rejects.toBeInstanceOf(EmailTimeoutError);
    await expect(email.send(MESSAGE)).rejects.toBeInstanceOf(EmailTimeoutError);
    expect(port.calls).toBe(2);
  });

  test("an empty or too long key is refused before anything is stored", async () => {
    const port = countingPort();
    const email = withEmailIdempotency(port, {
      store: memoryEmailIdempotencyStore(),
      maxKeyLength: 8,
    });

    for (const idempotencyKey of ["", "123456789"]) {
      const sent = email.send({ ...MESSAGE, idempotencyKey });
      await expect(sent).rejects.toBeInstanceOf(EmailIdempotencyError);
      await expect(sent).rejects.toMatchObject({ reason: "invalid-key" });
    }
    expect(port.calls).toBe(0);
  });

  test("keys expire after ttlMs and are stored under keyPrefix", async () => {
    let clock = 0;
    const store = memoryEmailIdempotencyStore({ now: () => clock });
    const keys: string[] = [];
    const port = countingPort();
    const email = withEmailIdempotency(port, {
      store: {
        claim: (key, record, ttl) => {
          keys.push(key);
          return store.claim(key, record, ttl);
        },
        put: store.put,
        release: store.release,
      },
      ttlMs: 1_000,
      keyPrefix: "app:mail:",
    });

    await email.send(MESSAGE);
    clock = 999;
    await email.send(MESSAGE);
    clock = 2_000;
    await email.send(MESSAGE);

    expect(port.calls).toBe(2);
    expect(keys[0]).toBe("app:mail:notification-42:email");
  });
});

describe("per-send idempotencyTtlMs", () => {
  function recordingStore(clock: () => number) {
    const store = memoryEmailIdempotencyStore({ now: clock });
    const ttls: number[] = [];
    return {
      ttls,
      store: {
        claim: (key: string, record: EmailIdempotencyRecord, ttl: number) => {
          ttls.push(ttl);
          return store.claim(key, record, ttl);
        },
        put: (key: string, record: EmailIdempotencyRecord, ttl: number) => {
          ttls.push(ttl);
          return store.put(key, record, ttl);
        },
        release: store.release,
      },
    };
  }

  test("overrides the decorator ttlMs for that key only", async () => {
    let clock = 0;
    const { store, ttls } = recordingStore(() => clock);
    const port = countingPort();
    const email = withEmailIdempotency(port, {
      store,
      ttlMs: 60_000,
      pendingTtlMs: 500,
    });

    await email.send({ ...MESSAGE, idempotencyTtlMs: 1_000 });
    await email.send({ ...MESSAGE, idempotencyKey: "other" });
    clock = 2_000;
    await email.send({ ...MESSAGE, idempotencyTtlMs: 1_000 });
    await email.send({ ...MESSAGE, idempotencyKey: "other" });

    expect(ttls.slice(0, 4)).toEqual([1_000, 1_000, 60_000, 60_000]);
    expect(port.calls).toBe(3);
  });

  test("a per-send TTL below the pending lease never lets a slow send go out twice", async () => {
    let clock = 0;
    const store = memoryEmailIdempotencyStore({ now: () => clock });
    const releases: (() => void)[] = [];
    let calls = 0;
    const slow: EmailPort = {
      async send() {
        calls += 1;
        await new Promise<void>((resolve) => releases.push(resolve));
        return { messageId: "<slow@example.com>" };
      },
    };
    const email = withEmailIdempotency(slow, {
      store,
      pendingTtlMs: 5_000,
      now: () => clock,
    });
    const message = { ...MESSAGE, idempotencyTtlMs: 1_000 };

    const first = email.send(message);
    while (calls === 0) await Bun.sleep(1);
    clock = 2_000;
    const retry = email.send(message).then(
      () => "sent",
      (error: { reason?: string }) => error.reason,
    );
    const outcome = await Promise.race([
      retry,
      Bun.sleep(200).then(() => "still sending"),
    ]);
    for (const release of releases) release();
    await first;

    expect(outcome).toBe("in-progress");
    expect(calls).toBe(1);
  });

  test("a bad per-send TTL is refused before anything is sent", async () => {
    const port = countingPort();
    const email = withEmailIdempotency(port, {
      store: memoryEmailIdempotencyStore(),
    });

    await expect(
      email.send({ ...MESSAGE, idempotencyTtlMs: 0 }),
    ).rejects.toThrow(
      "withEmailIdempotency: idempotencyTtlMs must be a positive whole number of milliseconds, not 0",
    );
    expect(port.calls).toBe(0);
  });
});

describe("count options", () => {
  test("a bad count names its own unit, not milliseconds", () => {
    expect(() => memoryEmailIdempotencyStore({ maxEntries: 0 })).toThrow(
      "memoryEmailIdempotencyStore: maxEntries must be a positive whole number of entries, not 0",
    );
    expect(() =>
      withEmailIdempotency(countingPort(), {
        store: memoryEmailIdempotencyStore(),
        maxKeyLength: -1,
      }),
    ).toThrow(
      "withEmailIdempotency: maxKeyLength must be a positive whole number of characters, not -1",
    );
  });
});

describe("memoryEmailIdempotencyStore", () => {
  test("drops the oldest keys beyond maxEntries", async () => {
    const store = memoryEmailIdempotencyStore({ maxEntries: 2 });
    const record = {
      state: "sent" as const,
      fingerprint: "f",
      messageId: null,
    };
    for (const key of ["a", "b", "c"]) await store.put(key, record, 1_000);

    expect(await store.claim("a", record, 1_000)).toBeUndefined();
    expect(await store.claim("c", record, 1_000)).toEqual(record);
  });
});

describe("cacheEmailIdempotencyStore", () => {
  test("dedupes through @anbase/cache and passes the ttl on", async () => {
    const cache = memoryCache();
    const ttls: (number | undefined)[] = [];
    const port = countingPort();
    const email = withEmailIdempotency(port, {
      store: cacheEmailIdempotencyStore({
        get: cache.get,
        delete: cache.delete,
        set: (key, value, ttlMs) => {
          ttls.push(ttlMs);
          return cache.set(key, value, ttlMs);
        },
      }),
      ttlMs: 5_000,
      pendingTtlMs: 1_000,
    });

    await email.send(MESSAGE);
    await email.send(MESSAGE);

    expect(port.calls).toBe(1);
    expect(ttls).toEqual([5_000, 5_000]);
  });

  test("a cached value that is not a record counts as absent", async () => {
    const cache = memoryCache();
    await cache.set("email-idempotency:notification-42:email", {
      state: "odd",
    });
    const port = countingPort();
    const email = withEmailIdempotency(port, {
      store: cacheEmailIdempotencyStore(cache),
    });

    await email.send(MESSAGE);
    expect(port.calls).toBe(1);
  });
});
