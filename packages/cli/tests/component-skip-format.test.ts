import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { componentAddCommand } from "../src/commands/component";
import type { RegistrySource } from "../src/registry/source";
import { onlyEnvelope, runCli } from "./support/json-cli";

const RAW = "export   const   widget = 1\n";

let cwd: string;

beforeEach(async () => {
  cwd = await mkdtemp(join(tmpdir(), "anbase-component-skip-format-"));
});

afterEach(async () => {
  await rm(cwd, { recursive: true, force: true });
});

function widgetSource(): RegistrySource {
  const summary = { id: "widget", name: "Widget", description: "a fake item" };
  return {
    kind: "local",
    async index() {
      return [summary];
    },
    async item(id) {
      if (id !== summary.id) return undefined;
      const file = { target: "src/components/ui/widget.tsx", content: RAW };
      return { ...summary, dependencies: [], files: [file] };
    },
  };
}

async function add(skipFormat: boolean): Promise<string[][]> {
  const formatted: string[][] = [];
  const code = await componentAddCommand({
    names: ["widget"],
    force: false,
    cwd,
    noManifest: true,
    skipFormat,
    source: widgetSource(),
    format: async (_dir, paths) => {
      formatted.push([...paths]);
    },
  });
  expect(code).toBe(0);
  return formatted;
}

describe("component add --skip-format", () => {
  test("by default the copied files go through the formatter", async () => {
    expect(await add(false)).toEqual([
      ["apps/client/src/components/ui/widget.tsx"],
    ]);
  });

  test("with it the formatter never runs and the files stay as the registry wrote them", async () => {
    expect(await add(true)).toEqual([]);
    const written = await readFile(
      join(cwd, "apps/client/src/components/ui/widget.tsx"),
      "utf8",
    );
    expect(written).toBe(RAW);
  });

  test("the flag is accepted by the strict parser, and refuses a value", async () => {
    const accepted = await runCli(
      [
        "component",
        "add",
        "sonner",
        "--no-manifest",
        "--dry-run",
        "--skip-format",
        "--json",
      ],
      cwd,
    );
    expect(accepted.exit).toBe(0);
    expect(onlyEnvelope(accepted).ok).toBe(true);

    const refused = await runCli(
      ["component", "add", "sonner", "--skip-format=yes", "--json"],
      cwd,
    );
    expect(refused.exit).toBe(2);
    const error = onlyEnvelope(refused).error;
    expect(error).toMatchObject({
      code: "INVALID_FLAG_VALUE",
      param: "--skip-format=yes",
    });
  });
});
