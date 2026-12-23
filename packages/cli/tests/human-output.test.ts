import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  captureHumanOutput,
  HUMAN_CASE_NAMES,
  HUMAN_OUTPUT_FIXTURE,
  type HumanOutputPlaces,
  prepareHumanOutputPlaces,
} from "./support/human-output";

// The fixture is written by scripts/capture-human-output.ts; regenerate it
// only for a deliberate change to human output, and review the diff.
const fixture: unknown = await Bun.file(HUMAN_OUTPUT_FIXTURE).json();

function expectedOutput(name: string): unknown {
  if (typeof fixture !== "object" || fixture === null) return undefined;
  return Object.entries(fixture).find(([key]) => key === name)?.[1];
}

describe("human output stays byte for byte", () => {
  let places: HumanOutputPlaces;
  beforeAll(async () => {
    places = await prepareHumanOutputPlaces();
  }, 60_000);
  afterAll(() => {
    places.dispose();
  });

  test.each([...HUMAN_CASE_NAMES])("%s", async (name) => {
    expect<unknown>(await captureHumanOutput(name, places)).toEqual(
      expectedOutput(name),
    );
  });

  test("a reader slower than the CLI still gets the whole output", async () => {
    const whole = await captureHumanOutput("list", places);
    const slow = await captureHumanOutput("list", places, { readAfterMs: 500 });
    expect(slow).toEqual(whole);
  });
});
