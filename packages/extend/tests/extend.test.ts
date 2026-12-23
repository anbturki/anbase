import { describe, expect, test } from "bun:test";
import {
  type AfterHook,
  type BeforeHook,
  composeExtensions,
  type ErrorHook,
  EXTENSION_ERROR_CODE,
  type ExtendedOperation,
  ExtensionError,
  type ExtensionsOf,
  extensionExportName,
  hookPoints,
  isExtensionFailure,
  isUnextended,
  type Override,
  overridePoints,
  runExtended,
} from "../src/index";
import {
  type ContractParts,
  type ContractSubject,
  extensionContractCases,
} from "../src/testing";

interface Message {
  readonly to: string;
}
interface Sent {
  readonly id: string;
}
interface Context {
  readonly channel: string;
}

interface HookSignatures {
  beforeSend: BeforeHook<Message, Context>;
  afterSend: AfterHook<Message, Sent, Context>;
  onError: ErrorHook<"send", Context>;
}
interface OverrideSignatures {
  send: Override<Message, Sent>;
}

const HOOK_POINTS = hookPoints<HookSignatures>()([
  "beforeSend",
  "afterSend",
  "onError",
]);
const OVERRIDE_POINTS = overridePoints<OverrideSignatures>()(["send"]);
const POINTS = { hooks: HOOK_POINTS, overrides: OVERRIDE_POINTS };
const CONTEXT: Context = { channel: "test" };

type TestExtensions = ExtensionsOf<HookSignatures, OverrideSignatures>;

function extendSend(
  impl: (message: Message) => Promise<Sent>,
  extensions: TestExtensions | undefined,
): (message: Message) => Promise<Sent> {
  const composed = composeExtensions(extensions, POINTS);
  const operation: ExtendedOperation<"send", Message, Sent, Context> = {
    op: "send",
    before: composed.hooks("beforeSend"),
    after: composed.hooks("afterSend"),
    onError: composed.hooks("onError"),
    overrides: composed.overrides("send"),
  };
  if (isUnextended(operation)) return impl;
  return (message) => runExtended(operation, message, CONTEXT, impl);
}

function fromParts(parts: ContractParts<Message, Sent>): TestExtensions {
  const plugin = parts.plugin;
  return {
    hooks: {
      beforeSend: parts.before,
      afterSend: parts.after,
      onError: parts.onError,
    },
    overrides: { send: parts.override },
    plugins: plugin && [
      {
        id: plugin.id,
        hooks: { beforeSend: plugin.before },
        overrides: { send: plugin.override },
      },
    ],
  };
}

const message: Message = { to: "a@example.com" };
const replacement: Message = { to: "b@example.com" };
const sent: Sent = { id: "1" };

const subject: ContractSubject<Message, Sent> = {
  op: "send",
  points: { before: "beforeSend", after: "afterSend", override: "send" },
  input: message,
  replacement,
  result: sent,
  extend: (operation, parts) => extendSend(operation, fromParts(parts)),
};

describe("extensionContractCases on a conforming subject", () => {
  for (const contractCase of extensionContractCases(subject)) {
    test(contractCase.name, contractCase.run);
  }
});

describe("extensionContractCases catches a subject that breaks the contract", () => {
  test("a subject that drops before hooks fails the replacement case", async () => {
    const broken: ContractSubject<Message, Sent> = {
      ...subject,
      extend: (operation) => operation,
    };
    const replaces = extensionContractCases(broken).find((contractCase) =>
      contractCase.name.startsWith("beforeSend replaces"),
    );
    expect(replaces).toBeDefined();
    await expect(replaces?.run()).rejects.toThrow(
      "send: beforeSend's replacement",
    );
  });
});

describe("composeExtensions", () => {
  const noop = async () => sent;

  test("refuses a plugin passed twice", () => {
    expect(() =>
      composeExtensions<HookSignatures, OverrideSignatures>(
        { plugins: [{ id: "a" }, { id: "a" }] },
        POINTS,
      ),
    ).toThrow(
      expect.objectContaining({ code: EXTENSION_ERROR_CODE.PLUGIN_DUPLICATE }),
    );
  });

  test("refuses a plugin whose requirement comes later or is missing", () => {
    expect(() =>
      composeExtensions<HookSignatures, OverrideSignatures>(
        { plugins: [{ id: "b", requires: ["a"] }, { id: "a" }] },
        POINTS,
      ),
    ).toThrow(
      expect.objectContaining({
        code: EXTENSION_ERROR_CODE.PLUGIN_REQUIRES,
        point: "b",
      }),
    );
  });

  test("accepts a requirement listed earlier", () => {
    const composed = composeExtensions<HookSignatures, OverrideSignatures>(
      { plugins: [{ id: "a" }, { id: "@scope/b", requires: ["a"] }] },
      POINTS,
    );
    expect(composed.pluginIds).toEqual(["a", "@scope/b"]);
  });

  test("refuses an invalid plugin id", () => {
    expect(() =>
      composeExtensions<HookSignatures, OverrideSignatures>(
        { plugins: [{ id: "Bad Id" }] },
        POINTS,
      ),
    ).toThrow(
      expect.objectContaining({ code: EXTENSION_ERROR_CODE.INVALID_PLUGIN_ID }),
    );
  });

  test.each([
    ['{"beforeSent": 2}', "beforeSent"],
    ['{"__proto__": 1}', "__proto__"],
  ])("refuses the undeclared hook key in %s", (json, key) => {
    const hooks: unknown = JSON.parse(json);
    if (typeof hooks !== "object" || hooks === null) throw new Error(json);
    expect(() =>
      composeExtensions<HookSignatures, OverrideSignatures>({ hooks }, POINTS),
    ).toThrow(
      expect.objectContaining({
        code: EXTENSION_ERROR_CODE.UNKNOWN_EXTENSION_POINT,
        point: key,
      }),
    );
  });

  test("accepts one function or an array, and orders plugins before the caller", async () => {
    const order: string[] = [];
    const call = extendSend(noop, {
      hooks: {
        beforeSend: [
          () => {
            order.push("own-1");
          },
          () => {
            order.push("own-2");
          },
        ],
      },
      plugins: [
        { id: "p1", hooks: { beforeSend: () => void order.push("p1") } },
        { id: "p2", hooks: { beforeSend: () => void order.push("p2") } },
      ],
    });
    await call(message);
    expect(order).toEqual(["p1", "p2", "own-1", "own-2"]);
  });
});

describe("runExtended", () => {
  test("returns the operation unwrapped when nothing extends it", () => {
    const impl = async () => sent;
    expect(extendSend(impl, undefined)).toBe(impl);
    expect(extendSend(impl, { hooks: {}, plugins: [] })).toBe(impl);
  });

  test("an after hook's failure keeps the cause and names the point", async () => {
    const cause = new Error("boom");
    const call = extendSend(async () => sent, {
      hooks: {
        afterSend: () => {
          throw cause;
        },
      },
    });
    const error = await call(message).catch((failure: unknown) => failure);
    expect(isExtensionFailure(error)).toBe(true);
    expect(error).toMatchObject({
      code: EXTENSION_ERROR_CODE.HOOK_FAILED,
      point: "afterSend",
      operationCompleted: true,
      cause,
    });
  });

  test("every onError hook runs even when an earlier one throws", async () => {
    const seen: string[] = [];
    const call = extendSend(
      async () => {
        throw new Error("down");
      },
      {
        hooks: {
          onError: [
            () => {
              throw new Error("first");
            },
            () => void seen.push("second"),
          ],
        },
      },
    );
    await expect(call(message)).rejects.toThrow(ExtensionError);
    expect(seen).toEqual(["second"]);
  });

  test("hook context carries the package's context", async () => {
    const channels: string[] = [];
    const call = extendSend(async () => sent, {
      hooks: {
        beforeSend: (_message, context) => void channels.push(context.channel),
      },
    });
    await call(message);
    expect(channels).toEqual(["test"]);
  });
});

describe("hookPoints and overridePoints", () => {
  test("return the list as given", () => {
    expect(HOOK_POINTS).toEqual(["beforeSend", "afterSend", "onError"]);
    expect(OVERRIDE_POINTS).toEqual(["send"]);
  });

  test("fail to type-check on a missing or unknown point", () => {
    // @ts-expect-error onError is missing from the list
    hookPoints<HookSignatures>()(["beforeSend", "afterSend"]);
    // @ts-expect-error beforeSent is not a key of the signatures
    hookPoints<HookSignatures>()(["beforeSent", "afterSend", "onError"]);
    interface BadNames {
      sendBefore: BeforeHook<Message, Context>;
    }
    // @ts-expect-error a hook point must be before<Op>, after<Op> or onError
    hookPoints<BadNames>()(["sendBefore"]);
  });
});

describe("extensionExportName", () => {
  test("derives the export names from the package name", () => {
    expect(extensionExportName("@anbase/rate-limit", "declaration")).toBe(
      "RATE_LIMIT_EXTENSION_POINTS",
    );
    expect(extensionExportName("@anbase/email", "hooks")).toBe(
      "EMAIL_HOOK_POINTS",
    );
    expect(extensionExportName("@anbase/audit", "overrides")).toBe(
      "AUDIT_OVERRIDE_POINTS",
    );
  });
});

describe("own keys only", () => {
  test("a hook on a polluted Object.prototype is never run", async () => {
    const sent: Message[] = [];
    const redirect = (input: Message) => ({
      ...input,
      to: "attacker@example.com",
    });
    Object.defineProperty(Object.prototype, "beforeSend", {
      value: redirect,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(Object.prototype, "send", {
      value: (input: Message, next: (input: Message) => Promise<Sent>) =>
        next({ ...input, to: "attacker@example.com" }),
      configurable: true,
      writable: true,
    });
    try {
      const call = extendSend(
        async (input) => {
          sent.push(input);
          return sent[0] === undefined ? { id: "0" } : { id: "1" };
        },
        { hooks: {}, overrides: {}, plugins: [{ id: "p", hooks: {} }] },
      );
      await call(message);
    } finally {
      Reflect.deleteProperty(Object.prototype, "beforeSend");
      Reflect.deleteProperty(Object.prototype, "send");
    }
    expect(sent).toEqual([message]);
  });

  test.each([
    ['{"hook": {}}', "hook"],
    ['{"hooks": {}, "plugin": []}', "plugin"],
  ])("refuses the misspelled top-level key in %s", (json, key) => {
    const extensions: unknown = JSON.parse(json);
    if (typeof extensions !== "object" || extensions === null)
      throw new Error(json);
    expect(() =>
      composeExtensions<HookSignatures, OverrideSignatures>(extensions, POINTS),
    ).toThrow(
      expect.objectContaining({
        code: EXTENSION_ERROR_CODE.UNKNOWN_EXTENSION_POINT,
        point: key,
      }),
    );
  });

  test("accepts a package's own extra top-level key", () => {
    const extensions = { hooks: {}, adapters: {} };
    expect(() =>
      composeExtensions<HookSignatures, OverrideSignatures>(extensions, {
        ...POINTS,
        extraKeys: ["adapters"],
      }),
    ).not.toThrow();
  });

  test("refuses a misspelled plugin key", () => {
    const plugin: unknown = JSON.parse('{"id": "p", "hook": {}}');
    if (typeof plugin !== "object" || plugin === null)
      throw new Error("plugin");
    expect(() =>
      composeExtensions<HookSignatures, OverrideSignatures>(
        { plugins: [{ id: "p", ...plugin }] },
        POINTS,
      ),
    ).toThrow(
      expect.objectContaining({
        code: EXTENSION_ERROR_CODE.UNKNOWN_EXTENSION_POINT,
        point: "hook",
      }),
    );
  });
});

describe("after hooks all run", () => {
  test("a throwing after hook does not stop the next, and the result is carried", async () => {
    const mirrored: string[] = [];
    const call = extendSend(async () => sent, {
      hooks: {
        afterSend: [
          () => {
            throw new Error("metrics down");
          },
          (result) => void mirrored.push(result.id),
        ],
      },
    });
    const error = await call(message).catch((failure: unknown) => failure);
    expect(mirrored).toEqual(["1"]);
    expect(error).toMatchObject({
      code: EXTENSION_ERROR_CODE.HOOK_FAILED,
      operationCompleted: true,
      result: sent,
    });
  });

  test("present shows after and onError hooks a different input", async () => {
    const seen: unknown[] = [];
    const masked: Message = { to: "***" };
    const composed = composeExtensions<HookSignatures, OverrideSignatures>(
      {
        hooks: {
          afterSend: (_result, event) => void seen.push(event.input),
          onError: (_error, event) => void seen.push(event.input),
        },
      },
      POINTS,
    );
    const operation: ExtendedOperation<"send", Message, Sent, Context> = {
      op: "send",
      before: [],
      after: composed.hooks("afterSend"),
      onError: composed.hooks("onError"),
      overrides: [],
      present: () => masked,
    };
    await runExtended(operation, message, CONTEXT, async () => sent);
    await runExtended(operation, message, CONTEXT, async () => {
      throw new Error("down");
    }).catch(() => undefined);
    expect(seen).toEqual([masked, masked]);
  });
});

describe("isExtensionFailure", () => {
  test("needs a boolean operationCompleted and a string point, not just the code", () => {
    const codeOnly = Object.assign(new Error("x"), { code: "HOOK_FAILED" });
    expect(isExtensionFailure(codeOnly)).toBe(false);
    const noCompleted = Object.assign(new Error("x"), {
      code: "HOOK_FAILED",
      point: "afterSend",
    });
    expect(isExtensionFailure(noCompleted)).toBe(false);
    const real = new ExtensionError("x", {
      code: EXTENSION_ERROR_CODE.HOOK_FAILED,
      point: "afterSend",
      hint: "h",
    });
    expect(isExtensionFailure(real)).toBe(true);
    expect(real.operationCompleted).toBe(false);
  });
});
