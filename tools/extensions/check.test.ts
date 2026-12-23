import { describe, expect, test } from "bun:test";
import { inspectPackage, type PackageFacts } from "./inspect";
import type { ViolationKind } from "./violations";

const DECLARATION = {
  package: "@anbase/demo",
  options: { defaults: ["DEMO_DEFAULTS"] },
  adapters: {
    ports: [
      {
        port: "DemoPort",
        registry: "DEMO_PROVIDERS",
        factory: "createDemoPort",
      },
    ],
  },
  hooks: {
    operations: ["send"],
    points: ["beforeSend", "afterSend", "onError"],
    entry: "extendDemoPort",
  },
  overrides: { points: ["send"], entry: "extendDemoPort" },
  plugins: { entry: "extendDemoPort" },
  legacy: [
    { option: "onRecordError", entry: "createDemoPort", rung: "overrides" },
  ],
};

const noop = () => undefined;

const EXPORTS = {
  DEMO_EXTENSION_POINTS: DECLARATION,
  DEMO_HOOK_POINTS: ["beforeSend", "afterSend", "onError"],
  DEMO_OVERRIDE_POINTS: ["send"],
  DEMO_DEFAULTS: { timeoutMs: 1 },
  DEMO_PROVIDERS: ["memory"],
  createDemoPort: noop,
  extendDemoPort: noop,
};

const SKILL = `# demo

## Extension points

\`extendDemoPort\` takes \`beforeSend\`, \`afterSend\`, \`onError\` and the \`send\` override.

## Next
`;

const TEST = `extensionContractCases({ points: { before: "beforeSend", after: "afterSend", override: "send" } }); // onError`;

function facts(overrides: Partial<PackageFacts> = {}): PackageFacts {
  return {
    name: "@anbase/demo",
    exports: EXPORTS,
    contractTest: TEST,
    skill: SKILL,
    source: "export interface X { onRecordError?: () => void }",
    needsPlugins: true,
    ...overrides,
  };
}

function kinds(input: PackageFacts): ViolationKind[] {
  return inspectPackage(input).map((violation) => violation.kind);
}

function withDeclaration(change: Record<string, unknown>): PackageFacts {
  return facts({
    exports: {
      ...EXPORTS,
      DEMO_EXTENSION_POINTS: { ...DECLARATION, ...change },
    },
  });
}

describe("inspectPackage", () => {
  test("a package meeting the contract has no violations", () => {
    expect(inspectPackage(facts())).toEqual([]);
  });

  test("no declaration export", () => {
    expect(kinds(facts({ exports: undefined }))).toEqual([
      "missing-declaration",
    ]);
  });

  test("a declaration that does not parse stops further rules", () => {
    expect(kinds(withDeclaration({ hooks: { points: "beforeSend" } }))).toEqual(
      ["invalid-declaration"],
    );
  });

  test("an exemption needs a reason from the closed set", () => {
    const exempt = withDeclaration({
      adapters: { exempt: "no-reason", note: "x" },
    });
    expect(kinds(exempt)).toEqual(["invalid-declaration"]);
  });

  test("another package's name", () => {
    expect(kinds(withDeclaration({ package: "@anbase/other" }))).toEqual([
      "wrong-package",
    ]);
  });

  test("a named default, factory or entry that dist does not export", () => {
    const {
      DEMO_DEFAULTS: _defaults,
      createDemoPort: _factory,
      ...rest
    } = EXPORTS;
    expect(kinds(facts({ exports: rest }))).toEqual([
      "missing-export",
      "missing-export",
      "missing-export",
    ]);
  });

  test("a registry that is not a list of ids", () => {
    const exports = { ...EXPORTS, DEMO_PROVIDERS: { memory: true } };
    expect(kinds(facts({ exports }))).toEqual(["registry-shape"]);
  });

  test("hook names outside the convention, an unknown operation, no onError, a duplicate", () => {
    const points = ["sendBefore", "beforeFetch", "afterSend", "afterSend"];
    const declared = withDeclaration({
      hooks: { ...DECLARATION.hooks, points },
    });
    const exports = { ...declared.exports, DEMO_HOOK_POINTS: points };
    const expected: ViolationKind[] = [
      "duplicate-point",
      "hook-name",
      "missing-on-error",
      "undocumented-point",
      "undocumented-point",
      "untested-point",
      "untested-point",
      "unknown-operation",
    ];
    expect(kinds(facts({ exports })).sort()).toEqual(expected.sort());
  });

  test("an exported points list that differs from the declaration", () => {
    const exports = { ...EXPORTS, DEMO_HOOK_POINTS: ["beforeSend", "onError"] };
    expect(kinds(facts({ exports }))).toEqual(["points-mismatch"]);
  });

  test("a plugin package that exempts plugins", () => {
    const exempt = withDeclaration({
      plugins: { exempt: "pure-functions", note: "none" },
    });
    expect(kinds(exempt)).toEqual(["missing-plugins"]);
    expect(kinds({ ...exempt, needsPlugins: false })).toEqual([]);
  });

  test("no contract test, or one that never names a point", () => {
    expect(kinds(facts({ contractTest: undefined }))).toEqual([
      "missing-contract-test",
    ]);
    const partial = `${TEST.replace("afterSend", "after")}`;
    expect(kinds(facts({ contractTest: partial }))).toEqual(["untested-point"]);
  });

  test("no skill section, or one that leaves a point out", () => {
    expect(kinds(facts({ skill: "# demo\n" }))).toEqual(["undocumented-point"]);
    const partial = SKILL.replace("`afterSend`, ", "");
    expect(kinds(facts({ skill: partial }))).toEqual(["undocumented-point"]);
  });

  test("an entry named as a call counts, a longer name does not", () => {
    const asCall = SKILL.replace(
      "`extendDemoPort` takes",
      "`extendDemoPort(port, extensions)` takes",
    );
    expect(kinds(facts({ skill: asCall }))).toEqual([]);
    const longer = SKILL.replace("`send` override", "`sendLater` override");
    expect(kinds(facts({ skill: longer }))).toEqual(["undocumented-point"]);
  });

  test("a point named only below the section does not count", () => {
    const moved = SKILL.replace(
      "`send` override.",
      "override.\n\n## Other\n\n`send`",
    );
    expect(kinds(facts({ skill: moved }))).toEqual(["undocumented-point"]);
  });

  test("a legacy option that left the source", () => {
    expect(kinds(facts({ source: "" }))).toEqual(["legacy-missing"]);
  });
});
