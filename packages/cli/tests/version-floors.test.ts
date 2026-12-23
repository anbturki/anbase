import { expect, test } from "bun:test";
import { Glob } from "bun";

// `bun run version:packages` rewrites versions.ts, so a test that spells an
// @anbase/* floor fails on the next release; read it with anbaseSpec instead.
const SPELLED_FLOOR = /@anbase\/[a-z0-9-]+@\^\d+\.\d+\.\d+/;

test("no cli test spells an @anbase/* version floor", async () => {
  const offenders: string[] = [];
  for await (const file of new Glob("**/*.ts").scan({ cwd: import.meta.dir })) {
    const text = await Bun.file(`${import.meta.dir}/${file}`).text();
    if (SPELLED_FLOOR.test(text)) offenders.push(file);
  }
  expect(offenders).toEqual([]);
});
