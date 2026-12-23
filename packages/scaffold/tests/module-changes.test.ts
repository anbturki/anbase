import { describe, expect, test } from "bun:test";
import type { Module } from "../src/module";
import {
  type ModuleChange,
  ModuleChangeShapeError,
  pendingChanges,
  reportChange,
} from "../src/module-changes";

function moduleWith(version: string, changes: ModuleChange[]): Module {
  return {
    id: "db",
    name: "db",
    description: "",
    category: "db",
    version,
    changes,
    async apply() {},
  };
}

const note = (version: string, summary = `changed in ${version}`) =>
  ({ kind: "note", version, summary }) as const;

const recorded = (version: string) => ({
  modules: { db: { version, appliedAt: "" } },
});

describe("pendingChanges", () => {
  test("lists the notes above the recorded version up to the module's, in version order", () => {
    const db = moduleWith("0.4.0", [
      note("0.5.0"),
      note("0.3.0"),
      note("0.2.0"),
      note("0.4.0"),
    ]);
    const pending = pendingChanges([db], recorded("0.2.0"));
    expect(pending.map((p) => p.change.version)).toEqual(["0.3.0", "0.4.0"]);
    expect(pending[0]?.recorded).toBe("0.2.0");
  });

  test("lists nothing for a module at its recorded version, or not applied", () => {
    const db = moduleWith("0.4.0", [note("0.4.0")]);
    expect(pendingChanges([db], recorded("0.4.0"))).toEqual([]);
    expect(pendingChanges([db], { modules: {} })).toEqual([]);
  });

  test("a module filter limits the list", () => {
    const db = moduleWith("0.4.0", [note("0.4.0")]);
    expect(pendingChanges([db], recorded("0.1.0"), ["auth"])).toEqual([]);
    expect(pendingChanges([db], recorded("0.1.0"), ["db"])).toHaveLength(1);
  });

  test("a hand-edited recorded version counts as older than every change", () => {
    const db = moduleWith("0.4.0", [note("0.1.0")]);
    expect(pendingChanges([db], recorded("latest"))).toHaveLength(1);
  });

  test("a malformed change is refused, naming the module", () => {
    const db = moduleWith("0.4.0", [note("next")]);
    expect(() => pendingChanges([db], recorded("0.1.0"))).toThrow(
      ModuleChangeShapeError,
    );
    expect(() => pendingChanges([db], recorded("0.1.0"))).toThrow(
      'Module "db" declares a malformed change: version must be a version such as 1.2.0, not "next"',
    );
  });
});

describe("reportChange", () => {
  test("a note reports its summary and its steps as next steps", () => {
    expect(
      reportChange({
        kind: "note",
        version: "0.2.0",
        summary: "The client moved",
        steps: ["Move src/a.ts to src/b.ts"],
      }),
    ).toEqual({
      summary: "The client moved",
      nextSteps: ["Move src/a.ts to src/b.ts"],
    });
  });
});
