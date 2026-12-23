import { describe, expect, test } from "bun:test";
import {
  type ExtensionPoint,
  extensionExport,
  RESERVED_WORDS,
} from "../src/modules/extension";

const POINT: ExtensionPoint = { module: "backend", reservedFiles: [] };

describe("extension export names", () => {
  test.each([...RESERVED_WORDS])(
    "refuses the reserved word %s for every extension point",
    (word) => {
      expect(() =>
        extensionExport(POINT, { extensionExport: word }, "appRoutes"),
      ).toThrow(
        `backend: extensionExport "${word}" is a JavaScript reserved word`,
      );
    },
  );

  test("accepts an ordinary camelCase name", () => {
    expect(
      extensionExport(POINT, { extensionExport: "myRoutes" }, "appRoutes"),
    ).toBe("myRoutes");
  });
});
