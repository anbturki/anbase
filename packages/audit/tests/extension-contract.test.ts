import { describe, expect, test } from "bun:test";
import type { KeysetPage } from "@anbase/db";
import {
  type ContractParts,
  type ContractSubject,
  extensionContractCases,
} from "@anbase/extend/testing";
import type {
  AuditEvent,
  AuditEventInput,
  AuditListQuery,
} from "../src/audit-event";
import type { AuditPort } from "../src/audit-port";
import { extendAuditPort } from "../src/extend-audit-port";
import type { AuditExtensions } from "../src/extension-points";

const EVENT: AuditEventInput = {
  action: "document.updated",
  actor: { kind: "user", id: "u1" },
  scopeId: "s1",
  surface: "http",
  requestId: "r1",
};
const PAGE: KeysetPage<AuditEvent> = {
  items: [],
  nextCursor: null,
  hasMore: false,
};

function unusedAppend(): Promise<void> {
  return Promise.reject(new Error("append is not under test"));
}

function unusedList(): Promise<KeysetPage<AuditEvent>> {
  return Promise.reject(new Error("list is not under test"));
}

function appendExtensions(
  parts: ContractParts<AuditEventInput, void>,
): AuditExtensions {
  const plugin = parts.plugin;
  return {
    hooks: {
      beforeAppend: parts.before,
      afterAppend: parts.after,
      onError: parts.onError,
    },
    plugins: plugin
      ? [{ id: plugin.id, hooks: { beforeAppend: plugin.before } }]
      : [],
  };
}

function listExtensions(
  parts: ContractParts<AuditListQuery, KeysetPage<AuditEvent>>,
): AuditExtensions {
  const plugin = parts.plugin;
  return {
    hooks: {
      beforeList: parts.before,
      afterList: parts.after,
      onError: parts.onError,
    },
    plugins: plugin
      ? [{ id: plugin.id, hooks: { beforeList: plugin.before } }]
      : [],
  };
}

const append: ContractSubject<AuditEventInput, void> = {
  op: "append",
  points: { before: "beforeAppend", after: "afterAppend" },
  input: EVENT,
  replacement: { ...EVENT, scopeId: "s2" },
  result: undefined,
  extend(operation, parts) {
    const port: AuditPort = { append: operation, list: unusedList };
    const extended = extendAuditPort(port, appendExtensions(parts));
    return (event) => extended.append(event);
  },
};

const list: ContractSubject<AuditListQuery, KeysetPage<AuditEvent>> = {
  op: "list",
  points: { before: "beforeList", after: "afterList" },
  input: { scopeId: "s1" },
  replacement: { scopeId: "s2" },
  result: PAGE,
  extend(operation, parts) {
    const port: AuditPort = { append: unusedAppend, list: operation };
    const extended = extendAuditPort(port, listExtensions(parts));
    return (query) => extended.list(query);
  },
};

describe("@anbase/audit extension contract: append (beforeAppend, afterAppend, onError)", () => {
  for (const contractCase of extensionContractCases(append)) {
    test(contractCase.name, contractCase.run);
  }
});

describe("@anbase/audit extension contract: list (beforeList, afterList, onError)", () => {
  for (const contractCase of extensionContractCases(list)) {
    test(contractCase.name, contractCase.run);
  }
});

describe("@anbase/audit extension contract: redact", () => {
  test("the redact override gets next, and the caller's wraps the plugin's", async () => {
    const order: string[] = [];
    const stored: (Record<string, unknown> | undefined)[] = [];
    const port: AuditPort = {
      append: async (event) => void stored.push(event.metadata),
      list: unusedList,
    };
    const audit = extendAuditPort(port, {
      plugins: [
        {
          id: "plugin-redact",
          overrides: {
            redact: async (metadata, next) => {
              order.push("plugin");
              return next({ ...metadata, plugin: true });
            },
          },
        },
      ],
      overrides: {
        redact: async (metadata, next) => {
          order.push("caller");
          return next({ ...metadata, caller: true });
        },
      },
    });
    await audit.append({ ...EVENT, metadata: { a: 1 } });
    expect(order).toEqual(["caller", "plugin"]);
    expect(stored).toEqual([{ a: 1, caller: true, plugin: true }]);
  });
});
