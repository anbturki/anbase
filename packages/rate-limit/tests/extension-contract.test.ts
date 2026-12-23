import { describe, expect, test } from "bun:test";
import {
  type ContractParts,
  type ContractSubject,
  extensionContractCases,
} from "@anbase/extend/testing";
import { memoryRateLimiter } from "../src/adapters/memory";
import { extendRateLimiterPort } from "../src/extend-rate-limiter-port";
import type {
  RateLimitExtensions,
  RateLimitKeyInput,
} from "../src/extension-points";
import type { AdmitResult, RateLimiterPort } from "../src/rate-limiter-port";

const INPUT: RateLimitKeyInput = { key: "sign-in:1.2.3.4" };
const REPLACEMENT: RateLimitKeyInput = { key: "sign-in:5.6.7.8" };

// The port takes a bare key, so the fake hands the operation back the
// subject's own input object for that key, as the contract cases compare them.
function asInput(key: string): RateLimitKeyInput {
  return key === REPLACEMENT.key ? REPLACEMENT : INPUT;
}

function unused(): Promise<never> {
  return Promise.reject(new Error("not under test"));
}

function admitExtensions(
  parts: ContractParts<RateLimitKeyInput, AdmitResult>,
): RateLimitExtensions {
  const plugin = parts.plugin;
  return {
    hooks: {
      beforeAdmit: parts.before,
      afterAdmit: parts.after,
      onError: parts.onError,
    },
    overrides: { admit: parts.override },
    plugins: plugin
      ? [
          {
            id: plugin.id,
            hooks: { beforeAdmit: plugin.before },
            overrides: { admit: plugin.override },
          },
        ]
      : [],
  };
}

function resetExtensions(
  parts: ContractParts<RateLimitKeyInput, void>,
): RateLimitExtensions {
  const plugin = parts.plugin;
  return {
    hooks: {
      beforeReset: parts.before,
      afterReset: parts.after,
      onError: parts.onError,
    },
    overrides: { reset: parts.override },
    plugins: plugin
      ? [
          {
            id: plugin.id,
            hooks: { beforeReset: plugin.before },
            overrides: { reset: plugin.override },
          },
        ]
      : [],
  };
}

const admit: ContractSubject<RateLimitKeyInput, AdmitResult> = {
  op: "admit",
  points: { before: "beforeAdmit", after: "afterAdmit", override: "admit" },
  input: INPUT,
  replacement: REPLACEMENT,
  result: { allowed: false, retryAfterMs: 1_000 },
  extend(operation, parts) {
    const port: RateLimiterPort = {
      kind: "memory",
      admit: (key) => operation(asInput(key)),
      reset: unused,
    };
    const extended = extendRateLimiterPort(port, admitExtensions(parts));
    return (input) => extended.admit(input.key);
  },
};

const reset: ContractSubject<RateLimitKeyInput, void> = {
  op: "reset",
  points: { before: "beforeReset", after: "afterReset", override: "reset" },
  input: INPUT,
  replacement: REPLACEMENT,
  result: undefined,
  extend(operation, parts) {
    const port: RateLimiterPort = {
      kind: "memory",
      admit: unused,
      reset: (key) => operation(asInput(key)),
    };
    const extended = extendRateLimiterPort(port, resetExtensions(parts));
    return (input) => extended.reset(input.key);
  },
};

describe("@anbase/rate-limit extension contract: admit (beforeAdmit, afterAdmit, onError, admit)", () => {
  for (const contractCase of extensionContractCases(admit)) {
    test(contractCase.name, contractCase.run);
  }
});

describe("@anbase/rate-limit extension contract: reset (beforeReset, afterReset, onError, reset)", () => {
  for (const contractCase of extensionContractCases(reset)) {
    test(contractCase.name, contractCase.run);
  }
});

describe("extendRateLimiterPort over a real limiter", () => {
  test("returns the port itself when nothing is added", () => {
    const port = memoryRateLimiter({ limit: 1, windowMs: 1_000 });
    expect(extendRateLimiterPort(port, {})).toBe(port);
  });

  test("afterAdmit observes refusals, and a beforeAdmit key change is what gets counted", async () => {
    const refused: string[] = [];
    const limiter = extendRateLimiterPort(
      memoryRateLimiter({ limit: 1, windowMs: 60_000, now: () => 0 }),
      {
        hooks: {
          beforeAdmit: (input) => ({ key: input.key.toLowerCase() }),
          afterAdmit: (result, event) => {
            if (!result.allowed) refused.push(event.input.key);
          },
        },
      },
    );
    expect(await limiter.admit("User@Example.com")).toEqual({ allowed: true });
    expect(await limiter.admit("user@example.com")).toEqual({
      allowed: false,
      retryAfterMs: 60_000,
    });
    expect(refused).toEqual(["user@example.com"]);
  });
});
