import {
  EXTENSION_EXPORT_KIND,
  type ExtensionExportKind,
  extensionExportName,
  isRungExemption,
} from "../../packages/extend/src/declaration";
import { ON_ERROR } from "../../packages/extend/src/hook-types";
import {
  declarationSchema,
  type ParsedDeclaration,
} from "./declaration-schema";
import {
  CONTRACT_KIT,
  CONTRACT_TEST_PATH,
  HOOK_NAME,
  SKILL_SECTION,
} from "./rules";
import type { Violation, ViolationKind } from "./violations";

/** Everything the rules read about one package, so they run without a file system. */
export interface PackageFacts {
  readonly name: string;
  /** The package's dist exports; undefined when it declares nothing. */
  readonly exports: Readonly<Record<string, unknown>> | undefined;
  readonly contractTest: string | undefined;
  readonly skill: string | undefined;
  /** Every `src/` file's text, for the legacy option check. */
  readonly source: string;
  readonly needsPlugins: boolean;
}

type Report = (kind: ViolationKind, detail: string, fix: string) => void;

const EXPORT_KIND = { function: "function", object: "object" } as const;
type ExportKind = (typeof EXPORT_KIND)[keyof typeof EXPORT_KIND];

function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function mentions(text: string, word: string): boolean {
  return new RegExp(`\\b${escaped(word)}\\b`).test(text);
}

function lowerFirst(text: string): string {
  return `${text.charAt(0).toLowerCase()}${text.slice(1)}`;
}

function sameList(actual: unknown, expected: readonly string[]): boolean {
  if (!Array.isArray(actual)) return false;
  return (
    actual.length === expected.length &&
    actual.every((item, index) => item === expected[index])
  );
}

function skillSection(skill: string): string | undefined {
  const start = skill.indexOf(`\n${SKILL_SECTION}\n`);
  if (start === -1) return undefined;
  const body = skill.slice(start + SKILL_SECTION.length + 2);
  const end = body.search(/\n## /);
  return end === -1 ? body : body.slice(0, end);
}

function expectExport(
  facts: PackageFacts,
  exports: Readonly<Record<string, unknown>>,
  report: Report,
  symbol: string,
  kind: ExportKind,
): void {
  const value = exports[symbol];
  const matches =
    kind === EXPORT_KIND.function
      ? typeof value === EXPORT_KIND.function
      : typeof value === EXPORT_KIND.object && value !== null;
  if (matches) return;
  report(
    "missing-export",
    `${symbol} is named in the declaration but dist exports no ${kind} by that name`,
    `export ${symbol} from ${facts.name}'s src/index.ts, or fix the name in the declaration`,
  );
}

function checkHookNames(
  hooks: {
    readonly operations: readonly string[];
    readonly points: readonly string[];
  },
  report: Report,
): void {
  const seen = new Set<string>();
  for (const point of hooks.points) {
    if (seen.has(point)) {
      report(
        "duplicate-point",
        `${point} is listed twice`,
        `list ${point} once`,
      );
    }
    seen.add(point);
    const match = HOOK_NAME.exec(point);
    if (match === null) {
      report(
        "hook-name",
        `${point} is not before<Op>, after<Op> or onError`,
        "rename the hook point to before<Op> or after<Op> for a port method, or onError",
      );
      continue;
    }
    const operation = match[2];
    if (operation === undefined) continue;
    if (!hooks.operations.includes(lowerFirst(operation))) {
      report(
        "unknown-operation",
        `${point} names ${lowerFirst(operation)}, which is not in operations (${hooks.operations.join(", ")})`,
        `add ${lowerFirst(operation)} to the declaration's operations, or rename the point`,
      );
    }
  }
  if (hooks.points.length && !seen.has(ON_ERROR)) {
    report(
      "missing-on-error",
      "the package declares hooks but no onError",
      "add onError to the hook points",
    );
  }
}

function checkPointsExport(
  facts: PackageFacts,
  exports: Readonly<Record<string, unknown>>,
  report: Report,
  kind: Exclude<ExtensionExportKind, typeof EXTENSION_EXPORT_KIND.declaration>,
  points: readonly string[],
): void {
  const symbol = extensionExportName(facts.name, kind);
  if (sameList(exports[symbol], points)) return;
  report(
    "points-mismatch",
    `${symbol} is missing or differs from the declaration's ${kind} points`,
    `export ${symbol} and use it as the declaration's ${kind}.points`,
  );
}

function checkTested(
  facts: PackageFacts,
  points: readonly string[],
  report: Report,
): void {
  const test = facts.contractTest;
  if (test === undefined || !test.includes(CONTRACT_KIT)) {
    report(
      "missing-contract-test",
      `${CONTRACT_TEST_PATH} is missing or does not run ${CONTRACT_KIT}`,
      `add ${CONTRACT_TEST_PATH} running ${CONTRACT_KIT} from @anbase/extend/testing`,
    );
    return;
  }
  for (const point of points.filter((name) => !mentions(test, name))) {
    report(
      "untested-point",
      `${point} is declared but ${CONTRACT_TEST_PATH} never names it`,
      `cover ${point} in ${CONTRACT_TEST_PATH}`,
    );
  }
}

function checkDocumented(
  facts: PackageFacts,
  names: readonly string[],
  report: Report,
): void {
  const section = facts.skill && skillSection(facts.skill);
  if (section === undefined || section === "") {
    report(
      "undocumented-point",
      `the package skill has no "${SKILL_SECTION}" section`,
      `add "${SKILL_SECTION}" to the package's SKILL.md, naming every point`,
    );
    return;
  }
  // `point` or `point(...)`: an entry is often documented as a call.
  const isNamed = (point: string) =>
    new RegExp(`\`${escaped(point)}[\`(]`).test(section);
  for (const name of names.filter((point) => !isNamed(point))) {
    report(
      "undocumented-point",
      `${name} is not documented in the skill's "${SKILL_SECTION}" section`,
      `name \`${name}\` in that section with its signature and default`,
    );
  }
}

function checkLegacy(
  facts: PackageFacts,
  exports: Readonly<Record<string, unknown>>,
  declaration: ParsedDeclaration,
  report: Report,
): void {
  for (const legacy of declaration.legacy ?? []) {
    expectExport(facts, exports, report, legacy.entry, EXPORT_KIND.function);
    const option = new RegExp(`\\b${escaped(legacy.option)}\\??:`);
    if (option.test(facts.source)) continue;
    report(
      "legacy-missing",
      `${legacy.option} is listed as legacy but no longer appears in src/`,
      "existing options are kept, never removed: restore it, or drop it from legacy in a major release",
    );
  }
}

function checkDeclaration(
  facts: PackageFacts,
  exports: Readonly<Record<string, unknown>>,
  declaration: ParsedDeclaration,
  report: Report,
): void {
  const { options, adapters, hooks, overrides, plugins } = declaration;
  if (!isRungExemption(options)) {
    for (const symbol of options.defaults) {
      expectExport(facts, exports, report, symbol, EXPORT_KIND.object);
    }
  }
  if (!isRungExemption(adapters)) {
    for (const port of adapters.ports) {
      if (port.factory)
        expectExport(
          facts,
          exports,
          report,
          port.factory,
          EXPORT_KIND.function,
        );
      if (port.registry === undefined) continue;
      const registry = exports[port.registry];
      const isList =
        Array.isArray(registry) &&
        registry.every((item) => typeof item === "string");
      if (!isList) {
        report(
          "registry-shape",
          `${port.registry} is not an exported list of adapter ids`,
          `export ${port.registry} as an as const array of strings`,
        );
      }
    }
  }
  const documented: string[] = [];
  const tested: string[] = [];
  if (!isRungExemption(hooks)) {
    checkHookNames(hooks, report);
    checkPointsExport(
      facts,
      exports,
      report,
      EXTENSION_EXPORT_KIND.hooks,
      hooks.points,
    );
    expectExport(facts, exports, report, hooks.entry, EXPORT_KIND.function);
    documented.push(...hooks.points, hooks.entry);
    tested.push(...hooks.points);
  }
  if (!isRungExemption(overrides)) {
    checkPointsExport(
      facts,
      exports,
      report,
      EXTENSION_EXPORT_KIND.overrides,
      overrides.points,
    );
    expectExport(facts, exports, report, overrides.entry, EXPORT_KIND.function);
    documented.push(...overrides.points);
    tested.push(...overrides.points);
  }
  if (isRungExemption(plugins)) {
    if (facts.needsPlugins) {
      report(
        "missing-plugins",
        "the package must take plugins, but its declaration exempts them",
        "accept plugins in the extension entry and declare plugins.entry",
      );
    }
  } else {
    expectExport(facts, exports, report, plugins.entry, EXPORT_KIND.function);
    documented.push(plugins.entry);
  }
  checkTested(facts, [...new Set(tested)], report);
  checkDocumented(facts, [...new Set(documented)], report);
  checkLegacy(facts, exports, declaration, report);
}

/** Every rule of the extension contract, for one package. */
export function inspectPackage(facts: PackageFacts): Violation[] {
  const violations: Violation[] = [];
  const report: Report = (kind, detail, fix) => {
    violations.push({ package: facts.name, kind, detail, fix });
  };
  const symbol = extensionExportName(
    facts.name,
    EXTENSION_EXPORT_KIND.declaration,
  );
  const exports = facts.exports;
  if (exports === undefined || !(symbol in exports)) {
    report(
      "missing-declaration",
      `dist exports no ${symbol}`,
      `declare the package's points with defineExtensionPoints from @anbase/extend and export ${symbol}`,
    );
    return violations;
  }
  const parsed = declarationSchema.safeParse(exports[symbol]);
  if (!parsed.success) {
    report(
      "invalid-declaration",
      parsed.error.issues
        .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
        .join("; "),
      "build the declaration with defineExtensionPoints so it type-checks",
    );
    return violations;
  }
  if (parsed.data.package !== facts.name) {
    report(
      "wrong-package",
      `${symbol}.package is ${parsed.data.package}`,
      `set package to ${facts.name}`,
    );
  }
  checkDeclaration(facts, exports, parsed.data, report);
  return violations;
}
