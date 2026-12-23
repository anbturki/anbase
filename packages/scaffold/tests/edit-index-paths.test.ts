import { describe, expect, test } from "bun:test";
import {
  applyKeyEdits,
  formatKeyPath,
  KEY_EDIT_FAILURE,
  type KeyEdit,
  KeyEditError,
  type KeyEditor,
  readKey,
  removeEdit,
  selectKeyEditor,
  setEdit,
} from "../src";

const jsonc = selectKeyEditor("jsonc");
const json = selectKeyEditor("json");
const yaml = selectKeyEditor("yaml");
const env = selectKeyEditor("env");

const WRANGLER = `{
  "name": "app",
  // mail
  "send_email": [
    // alerts: ops only
    { "name": "ALERTS", "destination_address": "ops@example.com" }, // keep
    {
      "name": "EMAIL", // ours
      "remote": true
    },
    // marketing
    { "name": "NEWS" } // last
  ]
}
`;

function refusal(editor: KeyEditor, text: string, edits: KeyEdit[]) {
  try {
    applyKeyEdits(editor, text, edits);
  } catch (error) {
    if (error instanceof KeyEditError) return error.failure;
    throw error;
  }
  return null;
}

describe("jsonc index paths", () => {
  test("a field of one item changes, every other line stays", () => {
    const out = applyKeyEdits(jsonc, WRANGLER, [
      setEdit(["send_email", 1, "remote"], false),
    ]);
    expect(out).toBe(WRANGLER.replace('"remote": true', '"remote": false'));
  });

  test("a field removed from one item keeps that item's other comments", () => {
    const out = applyKeyEdits(jsonc, WRANGLER, [
      removeEdit(["send_email", 1, "remote"]),
    ]);
    expect(out).toBe(
      WRANGLER.replace(
        `"name": "EMAIL", // ours
      "remote": true`,
        `"name": "EMAIL" // ours`,
      ),
    );
  });

  test("removing a middle item takes its lines and keeps the comments of the items after it", () => {
    const out = applyKeyEdits(jsonc, WRANGLER, [removeEdit(["send_email", 1])]);
    expect(out).toBe(`{
  "name": "app",
  // mail
  "send_email": [
    // alerts: ops only
    { "name": "ALERTS", "destination_address": "ops@example.com" }, // keep
    // marketing
    { "name": "NEWS" } // last
  ]
}
`);
  });

  test("removing the last item keeps the previous one's comment on its line", () => {
    const out = applyKeyEdits(jsonc, WRANGLER, [removeEdit(["send_email", 2])]);
    expect(out).toContain(
      `{ "name": "ALERTS", "destination_address": "ops@example.com" }, // keep`,
    );
    expect(out).not.toContain("NEWS");
    expect(out).toContain('"remote": true\n    }\n  ]');
  });

  test("an item appended after a commented one goes on a line of its own", () => {
    const out = applyKeyEdits(jsonc, WRANGLER, [
      setEdit(["send_email", 3], { name: "MAILER" }),
    ]);
    expect(out).toContain(`{ "name": "NEWS" }, // last
    {
      "name": "MAILER"
    }
  ]`);
    expect(readKey(jsonc, out, ["send_email", 3, "name"])).toBe("MAILER");
  });

  test("removals then an append, applied in order, keep every other comment", () => {
    const out = applyKeyEdits(jsonc, WRANGLER, [
      removeEdit(["send_email", 1]),
      setEdit(["send_email", 2], { name: "MAILER" }),
    ]);
    expect(out).toContain("// alerts: ops only");
    expect(out).toContain("// keep");
    expect(out).toContain("// marketing");
    expect(out).toContain("// last");
    expect(out).not.toContain("// ours");
  });

  test("removing every item writes []", () => {
    const out = applyKeyEdits(jsonc, WRANGLER, [
      removeEdit(["send_email", 2]),
      removeEdit(["send_email", 1]),
      removeEdit(["send_email", 0]),
    ]);
    expect(out).toContain('"send_email": []');
  });

  test("an index past the end, a negative or a fractional one is refused", () => {
    for (const index of [4, -1, 0.5]) {
      expect(
        refusal(jsonc, WRANGLER, [setEdit(["send_email", index], {})]),
      ).toBe(KEY_EDIT_FAILURE["invalid-path"]);
    }
  });

  test("an index into an object, or an array that does not exist, is refused", () => {
    expect(refusal(jsonc, WRANGLER, [setEdit(["name", 0], "x")])).toBe(
      KEY_EDIT_FAILURE["invalid-path"],
    );
    expect(refusal(jsonc, WRANGLER, [setEdit(["routes", 0], "x")])).toBe(
      KEY_EDIT_FAILURE["invalid-path"],
    );
  });
});

describe("json and yaml index paths", () => {
  test("json sets, appends and removes items", () => {
    const text = `{\n  "list": [\n    { "name": "a" },\n    { "name": "b" }\n  ]\n}\n`;
    const out = applyKeyEdits(json, text, [
      removeEdit(["list", 0]),
      setEdit(["list", 0, "name"], "c"),
      setEdit(["list", 1], { name: "d" }),
    ]);
    expect(JSON.parse(out)).toEqual({ list: [{ name: "c" }, { name: "d" }] });
  });

  test("yaml edits one item and keeps the comments of the others", () => {
    const text = "# top\nlist:\n  - name: a # first\n  - name: b\n";
    const out = applyKeyEdits(yaml, text, [
      setEdit(["list", 1, "name"], "c"),
      setEdit(["list", 2], { name: "d" }),
    ]);
    expect(out).toBe(
      "# top\nlist:\n  - name: a # first\n  - name: c\n  - name: d\n",
    );
  });

  test("an env key is never an index", () => {
    expect(refusal(env, "A=1\n", [setEdit([0], "x")])).toBe(
      KEY_EDIT_FAILURE["invalid-path"],
    );
  });
});

test("formatKeyPath writes an index in brackets", () => {
  expect(formatKeyPath(["send_email", 0, "name"])).toBe("send_email[0].name");
});
