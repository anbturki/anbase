import { describe, test } from "bun:test";
import {
  type ContractParts,
  type ContractSubject,
  extensionContractCases,
} from "@anbase/extend/testing";
import type { SendEmailInput, SendEmailResult } from "../src/email-port";
import { extendEmailPort } from "../src/extend-email-port";
import type { EmailExtensions } from "../src/extension-points";

function extensionsFrom(
  parts: ContractParts<SendEmailInput, SendEmailResult>,
): EmailExtensions {
  const plugin = parts.plugin;
  const plugins = plugin
    ? [
        {
          id: plugin.id,
          hooks: { beforeSend: plugin.before },
          overrides: { send: plugin.override },
        },
      ]
    : [];
  return {
    hooks: {
      beforeSend: parts.before,
      afterSend: parts.after,
      onError: parts.onError,
    },
    overrides: { send: parts.override },
    plugins,
  };
}

const subject: ContractSubject<SendEmailInput, SendEmailResult> = {
  op: "send",
  points: { before: "beforeSend", after: "afterSend", override: "send" },
  input: { to: "user@example.com", subject: "Hello", html: "<p>Hi</p>" },
  replacement: {
    to: "staging@example.com",
    subject: "Hello",
    html: "<p>Hi</p>",
  },
  result: { messageId: "<1@example.com>" },
  extend: (operation, parts) =>
    extendEmailPort({ send: operation }, extensionsFrom(parts)).send,
};

describe("@anbase/email extension contract (beforeSend, afterSend, onError, send)", () => {
  for (const contractCase of extensionContractCases(subject)) {
    test(contractCase.name, contractCase.run);
  }
});
