import {
  distinctWarnings,
  type Manifest,
  type ModuleWarning,
  type OwnershipMode,
  type PendingBump,
  SCAFFOLD_WARNING_CODE,
} from "@anbase/scaffold";
import { BOOLEAN_FLAG } from "../argv";
import { BUMP_SCOPE_LABEL, bumpCommand, PIN_FLAGS } from "../bumps";
import { VALUE_FLAG } from "../commands/flags";
import { CLI_COMMAND } from "../contract/commands";
import { cliLine, flagSpelling } from "../contract/spelling";
import type { EjectedReport } from "../eject/doctor-report";
import { EJECT_FLAG } from "../eject/flags";
import type { RecordedResource } from "../generators/resource/recorded";

const APPLY_FLAG = flagSpelling(BOOLEAN_FLAG.apply);

/** Top-level sections of the doctor result, which `--fields` can keep. */
export const DOCTOR_SECTIONS = [
  "project",
  "modules",
  "files",
  "ejected",
  "belowMinimum",
  "bumps",
  "unloaded",
  "refreshes",
  "resources",
  "findings",
] as const;
export type DoctorSection = (typeof DOCTOR_SECTIONS)[number];

export const FINDING_SEVERITIES = ["error", "warn"] as const;
export type FindingSeverity = (typeof FINDING_SEVERITIES)[number];
export const FINDING_SEVERITY = {
  error: "error",
  warn: "warn",
} as const satisfies Record<string, FindingSeverity>;

/** What each finding is about. An `error` finding makes doctor fail. */
export const DOCTOR_FINDING_CODES = [
  "RANGE_BELOW_MINIMUM",
  "RANGE_BELOW_FLOOR",
  "RANGE_PINNED",
  "FLOOR_UNCHECKED",
  "FLOOR_WORKSPACES_UNLISTED",
  "RANGES_UNCHECKED",
  "MODULE_NOT_LOADED",
  "EJECTED_COPY_MISSING",
  "EJECTED_SECOND_COPY",
  "EJECTED_UNRESOLVED",
  "EJECTED_BEHIND",
  "EJECTED_LATEST_UNKNOWN",
  "MANAGED_CONTENT_STALE",
  "RESOURCE_FILES_MISSING",
] as const;
export type DoctorFindingCode = (typeof DOCTOR_FINDING_CODES)[number];
export const DOCTOR_FINDING_CODE = {
  RANGE_BELOW_MINIMUM: "RANGE_BELOW_MINIMUM",
  RANGE_BELOW_FLOOR: "RANGE_BELOW_FLOOR",
  RANGE_PINNED: "RANGE_PINNED",
  FLOOR_UNCHECKED: "FLOOR_UNCHECKED",
  FLOOR_WORKSPACES_UNLISTED: "FLOOR_WORKSPACES_UNLISTED",
  RANGES_UNCHECKED: "RANGES_UNCHECKED",
  MODULE_NOT_LOADED: "MODULE_NOT_LOADED",
  EJECTED_COPY_MISSING: "EJECTED_COPY_MISSING",
  EJECTED_SECOND_COPY: "EJECTED_SECOND_COPY",
  EJECTED_UNRESOLVED: "EJECTED_UNRESOLVED",
  EJECTED_BEHIND: "EJECTED_BEHIND",
  EJECTED_LATEST_UNKNOWN: "EJECTED_LATEST_UNKNOWN",
  MANAGED_CONTENT_STALE: "MANAGED_CONTENT_STALE",
  RESOURCE_FILES_MISSING: "RESOURCE_FILES_MISSING",
} as const satisfies { readonly [K in DoctorFindingCode]: K };

/** Where a finding came from, when not from one of doctor's own checks. */
export const FINDING_SOURCES = ["module"] as const;
export type FindingSource = (typeof FINDING_SOURCES)[number];
export const FINDING_SOURCE = {
  module: "module",
} as const satisfies { readonly [K in FindingSource]: K };

type FindingFields = {
  severity: FindingSeverity;
  message: string;
  /** A command or step that clears it. */
  fix?: string;
};

/** One of doctor's own checks: its code is from the closed `DOCTOR_FINDING_CODES`. */
export type DoctorCheckFinding = FindingFields & {
  source?: undefined;
  code: DoctorFindingCode;
};

/** A warning a module recorded while doctor read the project; its code is the module's own (`REFRESH_FAILED`, `GUIDELINE_SKIPPED`, ...). */
export type ModuleWarningFinding = FindingFields & {
  source: typeof FINDING_SOURCE.module;
  code: ModuleWarning["code"];
};

export type DoctorFinding = DoctorCheckFinding | ModuleWarningFinding;

export type DoctorProject = {
  name: string;
  preset: string;
  scope: string;
  ownership: OwnershipMode;
};

export type DoctorFiles = {
  owned: number;
  patched: number;
  seeded: number;
  /** Where the project's own code lives. */
  seededPaths: readonly { path: string; module: string }[];
};

/** A workspace's range below what the modules' generated code imports (`@anbase/*`), or below a module's floor (`reason` set). */
export type DoctorBelowMinimum = {
  workspace: string;
  package: string;
  /** The range the workspace declares. */
  range: string;
  minimum: string;
  /** The range a bump writes: the declared operator over `minimum`. */
  raiseTo: string;
  modules: readonly string[];
  /** The project pinned it: reported, never a failure. */
  pinned: boolean;
  /** Why a module's floor asks for it; absent when generated code imports it. */
  reason?: string;
  /** The groups declaring it, when more than one: set each by hand. */
  byHand?: readonly string[];
};

/** A bump to run in `workspace` for an unpinned range below the minimum. */
export type DoctorBump = {
  workspace: string;
  command: string;
};

/** An applied module and the version the manifest records for it. */
export type AppliedModule = { id: string; version: string };

/** The manifest's applied modules with their recorded versions, in manifest order. */
export function appliedModulesOf(
  manifest: Pick<Manifest, "modules">,
): AppliedModule[] {
  return Object.entries(manifest.modules).map(([id, entry]) => ({
    id,
    version: entry.version,
  }));
}

export type DoctorData = {
  project: DoctorProject;
  modules: readonly AppliedModule[];
  /** Absent for a create-once project, which records no files. */
  files?: DoctorFiles;
  ejected?: readonly EjectedReport[];
  belowMinimum?: readonly DoctorBelowMinimum[];
  bumps?: readonly DoctorBump[];
  /** Applied modules with no loaded definition, so left out of the checks. */
  unloaded?: readonly string[];
  /** Files whose anbase-managed content (an AGENTS.md block) is behind the project. */
  refreshes?: readonly { path: string; module: string }[];
  /** Resources `anbase generate resource` recorded, with any of their files that are gone. */
  resources?: readonly RecordedResource[];
  findings: readonly DoctorFinding[];
};

export function belowMinimumOf(bump: PendingBump): DoctorBelowMinimum {
  return {
    workspace: bump.workspace,
    package: bump.name,
    range: bump.declared,
    minimum: bump.minimum,
    raiseTo: bump.range,
    modules: bump.modules,
    pinned: bump.pinned === true,
    reason: bump.reason,
    byHand: bump.byHand,
  };
}

export function bumpOf(bump: PendingBump): DoctorBump {
  return {
    workspace: bump.workspace,
    command: bumpCommand(bump),
  };
}

/** What the report is built from: its sections, and the warnings modules recorded while doctor read the project. */
export type DoctorReport = Omit<DoctorData, "findings"> & {
  moduleWarnings?: readonly ModuleWarning[];
  /** What the floor check recorded: floors it could not compare, workspaces it could not list. */
  floorWarnings?: readonly ModuleWarning[];
};

/** The doctor finding for each warning the floor check records. */
const FLOOR_FINDING_CODES: Readonly<Record<string, DoctorFindingCode>> = {
  [SCAFFOLD_WARNING_CODE.FLOOR_UNCHECKED]: DOCTOR_FINDING_CODE.FLOOR_UNCHECKED,
  [SCAFFOLD_WARNING_CODE.FLOOR_WORKSPACES_UNLISTED]:
    DOCTOR_FINDING_CODE.FLOOR_WORKSPACES_UNLISTED,
};

function floorFindings(warnings: readonly ModuleWarning[]): DoctorFinding[] {
  return warnings.map((warning) => ({
    severity: FINDING_SEVERITY.warn,
    code:
      FLOOR_FINDING_CODES[warning.code] ?? DOCTOR_FINDING_CODE.FLOOR_UNCHECKED,
    message: warning.message,
    fix: warning.hint,
  }));
}

/** One finding per problem the doctor report holds, errors first. */
export function findingsOf(
  report: DoctorReport,
  rangesUnchecked: string | undefined,
): DoctorFinding[] {
  const { moduleWarnings = [], floorWarnings = [], ...data } = report;
  const findings = [
    ...ejectedFindings(data.ejected ?? []),
    ...rangeFindings(data.belowMinimum ?? []),
    ...floorFindings(floorWarnings),
    ...unloadedFindings(data.unloaded ?? []),
    ...refreshFindings(data.refreshes ?? []),
    ...resourceFindings(data.resources ?? []),
    ...warningFindings(moduleWarnings),
  ];
  if (rangesUnchecked !== undefined) {
    findings.push({
      severity: FINDING_SEVERITY.warn,
      code: DOCTOR_FINDING_CODE.RANGES_UNCHECKED,
      message: `Could not check ${BUMP_SCOPE_LABEL} ranges: ${rangesUnchecked}`,
    });
  }
  return [
    ...findings.filter((f) => f.severity === FINDING_SEVERITY.error),
    ...findings.filter((f) => f.severity === FINDING_SEVERITY.warn),
  ];
}

function resourceFindings(
  resources: readonly RecordedResource[],
): DoctorFinding[] {
  return resources.flatMap((resource) => {
    if (resource.missing === undefined) return [];
    return [
      {
        severity: FINDING_SEVERITY.warn,
        code: DOCTOR_FINDING_CODE.RESOURCE_FILES_MISSING,
        message: `The resource ${resource.name} is recorded, but ${resource.missing.join(" and ")} no longer exist.`,
        fix: `Restore the files, or remove the resource by hand: its files, its two barrel lines and resources.${resource.name} in the manifest.`,
      },
    ];
  });
}

function warningFindings(
  warnings: readonly ModuleWarning[],
): ModuleWarningFinding[] {
  return distinctWarnings(warnings).map((warning) => ({
    source: FINDING_SOURCE.module,
    severity: FINDING_SEVERITY.warn,
    code: warning.code,
    message: warning.message,
    fix: warning.hint,
  }));
}

function refreshFindings(
  refreshes: readonly { path: string; module: string }[],
): DoctorFinding[] {
  return refreshes.map(({ path, module }) => ({
    severity: FINDING_SEVERITY.warn,
    code: DOCTOR_FINDING_CODE.MANAGED_CONTENT_STALE,
    message: `${path}: ${module}'s managed content is behind the project (an installed package, an applied module or a guideline changed since it was written).`,
    fix: cliLine(CLI_COMMAND.upgrade, APPLY_FLAG),
  }));
}

function ejectedFindings(reports: readonly EjectedReport[]): DoctorFinding[] {
  return reports.flatMap((report) => ejectedFindingsOf(report));
}

function ejectedFindingsOf(report: EjectedReport): DoctorFinding[] {
  const name = report.package;
  const findings: DoctorFinding[] = [];
  if (report.latest === undefined) {
    findings.push({
      severity: FINDING_SEVERITY.warn,
      code: DOCTOR_FINDING_CODE.EJECTED_LATEST_UNKNOWN,
      message: `${name}: the latest published version is unknown (registry not reachable: ${report.latestError}).`,
    });
  }
  if (report.dependents === undefined) {
    findings.push({
      severity: FINDING_SEVERITY.error,
      code: DOCTOR_FINDING_CODE.EJECTED_COPY_MISSING,
      message: `${name}: the ejected copy's directory ${report.dir} is missing.`,
      fix: cliLine(CLI_COMMAND.reattach, name),
    });
    return findings;
  }
  for (const dir of report.dependents.unresolved) {
    findings.push({
      severity: FINDING_SEVERITY.warn,
      code: DOCTOR_FINDING_CODE.EJECTED_UNRESOLVED,
      message: `${name}: ${dir || "."} declares it but does not resolve it.`,
    });
  }
  for (const dependent of report.dependents.split) {
    findings.push({
      severity: FINDING_SEVERITY.error,
      code: DOCTOR_FINDING_CODE.EJECTED_SECOND_COPY,
      message: `${name}: ${dependent.dir || "."} resolves ${dependent.resolved}, a second copy.`,
      fix: `Check the root package.json still has ${report.link}.${name} = ${report.linkSpec}, then install.`,
    });
  }
  if (report.tooFarBehind) {
    findings.push({
      severity: FINDING_SEVERITY.error,
      code: DOCTOR_FINDING_CODE.EJECTED_BEHIND,
      message: `${name}: ${report.behind} release(s) behind ${report.latest}, at or past ${flagSpelling(EJECT_FLAG.failBehind)}.`,
      fix: cliLine(CLI_COMMAND.upstream, name),
    });
  }
  return findings;
}

function rangeFindings(below: readonly DoctorBelowMinimum[]): DoctorFinding[] {
  return below.map((entry) => {
    const where = `${entry.workspace}: ${entry.package} ${entry.range} is below ${entry.raiseTo}`;
    if (entry.pinned) {
      return {
        severity: FINDING_SEVERITY.warn,
        code: DOCTOR_FINDING_CODE.RANGE_PINNED,
        message: `${where} (pinned, left as it is).`,
        fix: cliLine(
          CLI_COMMAND.upgrade,
          flagSpelling(PIN_FLAGS.unpin),
          entry.package,
          APPLY_FLAG,
        ),
      };
    }
    if (entry.reason !== undefined) {
      return {
        severity: FINDING_SEVERITY.error,
        code: DOCTOR_FINDING_CODE.RANGE_BELOW_FLOOR,
        message: `${where}, the floor ${entry.modules.join(", ")} sets: ${entry.reason}.`,
        fix: floorFix(entry),
      };
    }
    return {
      severity: FINDING_SEVERITY.error,
      code: DOCTOR_FINDING_CODE.RANGE_BELOW_MINIMUM,
      message: `${where}; typecheck can fail until it is raised.`,
      fix: cliLine(CLI_COMMAND.upgrade, APPLY_FLAG),
    };
  });
}

function floorFix(entry: DoctorBelowMinimum): string {
  if (entry.byHand === undefined)
    return cliLine(CLI_COMMAND.upgrade, APPLY_FLAG);
  return `${entry.workspace}/package.json declares ${entry.package} in ${entry.byHand.join(" and ")}: set each to ${entry.raiseTo}, then bun install (bun add rewrites one group only).`;
}

function unloadedFindings(unloaded: readonly string[]): DoctorFinding[] {
  if (!unloaded.length) return [];
  return [
    {
      severity: FINDING_SEVERITY.warn,
      code: DOCTOR_FINDING_CODE.MODULE_NOT_LOADED,
      message: `Applied but not loaded, so left out: ${unloaded.join(", ")}.`,
      fix: `${cliLine(CLI_COMMAND.list, flagSpelling(VALUE_FLAG.cwd), ".", flagSpelling(BOOLEAN_FLAG.json))} names the installed ones; register each with ${cliLine(CLI_COMMAND.add, "<package>")}`,
    },
  ];
}
