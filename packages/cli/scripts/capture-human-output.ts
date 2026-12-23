import {
  captureHumanOutput,
  HUMAN_CASE_NAMES,
  HUMAN_OUTPUT_FIXTURE,
  type HumanCaseName,
  type HumanOutput,
  prepareHumanOutputPlaces,
} from "../tests/support/human-output";

const places = await prepareHumanOutputPlaces();
try {
  const captured: Partial<Record<HumanCaseName, HumanOutput>> = {};
  for (const name of HUMAN_CASE_NAMES) {
    captured[name] = await captureHumanOutput(name, places);
  }
  await Bun.write(
    HUMAN_OUTPUT_FIXTURE,
    `${JSON.stringify(captured, null, 2)}\n`,
  );
  process.stdout.write(
    `Wrote ${HUMAN_CASE_NAMES.length} cases to ${HUMAN_OUTPUT_FIXTURE}\n`,
  );
} finally {
  places.dispose();
}
