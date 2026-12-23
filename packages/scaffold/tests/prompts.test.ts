import { afterEach, describe, expect, test } from "bun:test";
import { PassThrough } from "node:stream";
import {
  CANCELLED_MESSAGE,
  configurePrompts,
  createPrompts,
  InputRequiredError,
  PROMPT_MODE,
  PromptCancelledError,
  type PromptIo,
  prompts,
} from "../src";

const PRESETS = [
  { value: "empty", label: "Empty" },
  { value: "api", label: "API" },
] as const;

function capture(): { io: PromptIo; text: () => string } {
  const output = new PassThrough();
  const chunks: string[] = [];
  output.on("data", (chunk: Buffer) => chunks.push(chunk.toString()));
  return {
    io: { input: new PassThrough(), output },
    text: () => chunks.join(""),
  };
}

async function thrown(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (err) {
    return err;
  }
  throw new Error("expected the prompt to throw");
}

afterEach(() => {
  configurePrompts(PROMPT_MODE.interactive);
});

describe("non-interactive prompts", () => {
  const unattended = createPrompts(PROMPT_MODE.nonInteractive);

  test("a question with an unattended answer returns it", async () => {
    expect(await unattended.text({ message: "Name", unattended: "app" })).toBe(
      "app",
    );
    expect(
      await unattended.confirm({ message: "Keep?", unattended: false }),
    ).toBe(false);
    expect(
      await unattended.select({
        message: "Preset",
        options: PRESETS,
        unattended: "api",
      }),
    ).toBe("api");
    expect(
      await unattended.multiselect({
        message: "Presets",
        options: PRESETS,
        unattended: ["empty"],
      }),
    ).toEqual(["empty"]);
  });

  test("a text default for the interactive prompt is not an unattended answer", async () => {
    const err = await thrown(
      unattended.text({
        message: "App name",
        defaultValue: "my-app",
        flag: "<app-name>",
        usage: "anbase init <app-name>",
      }),
    );
    expect(err).toBeInstanceOf(InputRequiredError);
    expect(err).toMatchObject({
      prompt: "App name",
      flag: "<app-name>",
      usage: "anbase init <app-name>",
      choices: undefined,
    });
  });

  test("a select without an answer names its flag and the option values", async () => {
    const err = await thrown(
      unattended.select({
        message: "Pick a preset",
        options: PRESETS,
        flag: "--preset",
      }),
    );
    expect(err).toMatchObject({ flag: "--preset", choices: ["empty", "api"] });
    expect((err as Error).message).toBe(
      '"Pick a preset" needs an answer, and this run does not prompt (no terminal, or --json, --no-input, --yes or CI is set). Pass --preset (one of: empty, api).',
    );
  });

  test("a confirm without an answer requires its flag instead of defaulting", async () => {
    const err = await thrown(
      unattended.confirm({
        message: "Apply?",
        initialValue: true,
        flag: "--yes",
      }),
    );
    expect(err).toMatchObject({ flag: "--yes", prompt: "Apply?" });
    expect((err as Error).message).toEndWith("Pass --yes.");
  });

  test("a question naming no flag says to run in a terminal", async () => {
    const err = await thrown(unattended.confirm({ message: "Go?" }));
    expect((err as Error).message).toEndWith("Run it in a terminal.");
  });

  test("messages print exactly as in interactive mode", () => {
    const quiet = capture();
    const asking = capture();
    for (const [mode, sink] of [
      [PROMPT_MODE.nonInteractive, quiet],
      [PROMPT_MODE.interactive, asking],
    ] as const) {
      const api = createPrompts(mode, sink.io);
      api.intro("anbase add");
      api.note("Plan body", "Plan");
      api.outro("Done.");
    }
    expect(quiet.text()).toContain("Plan body");
    expect(quiet.text()).toBe(asking.text());
  });
});

describe("cancelling an interactive prompt", () => {
  test("throws PromptCancelledError after printing Cancelled.", async () => {
    const sink = capture();
    const api = createPrompts(PROMPT_MODE.interactive, {
      ...sink.io,
      signal: AbortSignal.abort(),
    });
    const err = await thrown(api.confirm({ message: "Apply?" }));
    expect(err).toBeInstanceOf(PromptCancelledError);
    expect((err as Error).message).toBe(CANCELLED_MESSAGE);
    expect(sink.text()).toContain(CANCELLED_MESSAGE);
  });
});

describe("configurePrompts", () => {
  test("switches the shared prompts to the selected mode", async () => {
    configurePrompts(PROMPT_MODE.nonInteractive);
    expect(await prompts.confirm({ message: "Keep?", unattended: true })).toBe(
      true,
    );
    expect(await thrown(prompts.confirm({ message: "Apply?" }))).toBeInstanceOf(
      InputRequiredError,
    );
  });
});
