import { describe, expect, test } from "bun:test";
import {
  checkSubsets,
  sharedEntryFile,
} from "../src/modules/backend/entry-templates";
import type { StartupCheck } from "../src/modules/startup-checks";

const STORAGE: StartupCheck = {
  name: "assertStorageConfigured",
  path: "apps/backend/src/lib/storage.ts",
};
const QUEUE: StartupCheck = {
  name: "assertQueueConfigured",
  path: "apps/backend/src/lib/queue.ts",
};

describe("startup check sets an entry is matched against", () => {
  test("every subset, in the known order, so one module's check alone still matches", () => {
    expect(checkSubsets([STORAGE, QUEUE])).toEqual([
      [],
      [STORAGE],
      [QUEUE],
      [STORAGE, QUEUE],
    ]);
  });

  test("an entry rendered with only the second check is one of the candidates", () => {
    const entry = sharedEntryFile("@demo", [QUEUE]);
    const candidates = checkSubsets([STORAGE, QUEUE]).map((checks) =>
      sharedEntryFile("@demo", checks),
    );
    expect(candidates).toContain(entry);
    expect(entry).toContain("  assertQueueConfigured();\n");
    expect(entry).not.toContain("assertStorageConfigured");
  });
});
