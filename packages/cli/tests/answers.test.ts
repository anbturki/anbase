import { describe, expect, test } from "bun:test";
import {
  type AnswerableModule,
  AnswerError,
  defaultAnswers,
  parseAnswers,
  withDefaultAnswers,
} from "../src/answers";
import { modulesByIds } from "../src/discovery";

const modules = modulesByIds(["anbase", "db", "client", "auth"]);

describe("parseAnswers", () => {
  test("coerces each declared kind", () => {
    expect(
      parseAnswers(
        [
          "auth.methods=emailCode, emailLink",
          "anbase.registry=verdaccio",
          "client.sameOriginApiProxy=true",
          "db.acknowledgeExistingDb=false",
        ],
        modules,
      ),
    ).toEqual({
      auth: { methods: ["emailCode", "emailLink"] },
      anbase: { registry: "verdaccio" },
      client: { sameOriginApiProxy: true },
      db: { acknowledgeExistingDb: false },
    });
  });

  test("coerces integer and text answers", () => {
    expect(
      parseAnswers(
        [
          "base.portBlock=3900",
          "base.apiPort=4000",
          "base.bindAddress=0.0.0.0",
        ],
        modulesByIds(["base"]),
      ),
    ).toEqual({
      base: { portBlock: 3900, apiPort: 4000, bindAddress: "0.0.0.0" },
    });
  });

  test("two keys on one module merge", () => {
    const answers = parseAnswers(
      ["anbase.registry=npm", "anbase.registry=verdaccio"],
      modules,
    );
    expect(answers.anbase).toEqual({ registry: "verdaccio" });
  });

  test.each([
    ["auth.methods=passkey", "unknown: passkey"],
    ["anbase.registry=github", "takes one of npm, verdaccio"],
    ["client.sameOriginApiProxy=yes", "takes true or false"],
    ["auth.provider=google", "unknown key; it takes methods"],
    [
      "shared.anything=1",
      "unknown key; it takes extensionFile, extensionExport",
    ],
    ["biome.anything=1", "unknown key; it takes no answers"],
    ["base.portBlock=39oo", "takes an integer from 1024 to 65528"],
    ["base.portBlock=65532", "takes an integer from 1024 to 65528"],
    ["base.webPort=80", "takes an integer from 1024 to 65535"],
    ["base.bindAddress=localhost", "takes an IPv4 address"],
    ["email.provider=resend", '"email" is not a module this command applies'],
    ["auth.methods", "takes <module>.<key>=<value>"],
  ])("rejects %p", (raw, message) => {
    const withBase = [...modules, ...modulesByIds(["base", "shared", "biome"])];
    expect(() => parseAnswers([raw], withBase)).toThrow(AnswerError);
    expect(() => parseAnswers([raw], withBase)).toThrow(message);
  });
});

describe("withDefaultAnswers", () => {
  const toggles: AnswerableModule = {
    id: "toggles",
    name: "toggles",
    description: "",
    category: "devops",
    version: "0.1.0",
    answerSpecs: {
      proxy: {
        kind: "boolean",
        description: "(default: false)",
        default: false,
      },
      methods: {
        kind: "choices",
        values: ["a", "b"],
        description: "(default: all)",
        default: ["a", "b"],
      },
      port: { kind: "integer", min: 1, max: 9, description: "derived" },
    },
    async apply() {},
  };
  const plain: AnswerableModule = {
    ...toggles,
    id: "plain",
    answerSpecs: undefined,
  };

  test("declared defaults are recorded; a derived answer stays absent", () => {
    expect(defaultAnswers(toggles)).toEqual({
      proxy: false,
      methods: ["a", "b"],
    });
  });

  test("passed answers win, and a module with no specs gets an empty entry", () => {
    expect(
      withDefaultAnswers([toggles, plain], { toggles: { proxy: true } }),
    ).toEqual({
      toggles: { proxy: true, methods: ["a", "b"] },
      plain: {},
    });
  });
});

describe("a text answer's check", () => {
  const throwing: AnswerableModule = {
    id: "probe",
    name: "probe",
    description: "",
    category: "devops",
    version: "0.0.1",
    async apply() {},
    answerSpecs: {
      mode: {
        kind: "text",
        pattern: /^[a-z]+$/,
        format: "lowercase letters",
        description: "",
        check: (value) => {
          if (value === "boom") throw new Error("the check itself failed");
          return value === "bad" ? "bad is refused" : undefined;
        },
      },
    },
  };

  test("refuses with its reason", () => {
    expect(() => parseAnswers(["probe.mode=bad"], [throwing])).toThrow(
      new AnswerError("--answer probe.mode=bad: bad is refused."),
    );
  });

  test("a check that throws refuses as an AnswerError with its message", () => {
    expect(() => parseAnswers(["probe.mode=boom"], [throwing])).toThrow(
      new AnswerError("--answer probe.mode=boom: the check itself failed."),
    );
  });
});
