import { withColors, withExecSignal } from "@anbase/scaffold";
import { BOOLEAN_FLAG, scanArgv } from "../argv";
import { colorEnabledFor } from "../contract/color-mode";
import type { EnvelopeCommand } from "../contract/commands";
import type { EnvelopeData } from "../contract/envelope";
import { OUTPUT_MODE } from "../contract/output-mode";
import { selectReporter } from "../contract/reporter";
import type { TextSink } from "../contract/reporters/json";
import { lastResortFor, runReported } from "../contract/run-reported";
import { flagSpelling } from "../contract/spelling";
import { withStdoutOnStderr } from "../contract/stdout-guard";
import { envelopeCommandOf, runLine } from "../run-line";

/** The JSON document `anbase <argv> --json` prints, as an object. */
export interface EnvelopeDocument {
  v: number;
  ok: boolean;
  command?: EnvelopeCommand;
  data?: EnvelopeData;
  error?: EnvelopeData;
}

const JSON_FLAG = flagSpelling(BOOLEAN_FLAG.json);
const NEVER_ABORTS = new AbortController().signal;

function isDocument(value: unknown): value is EnvelopeDocument {
  return (
    typeof value === "object" &&
    value !== null &&
    "ok" in value &&
    typeof value.ok === "boolean"
  );
}

function capture(): { sink: TextSink; document: () => EnvelopeDocument } {
  const written: string[] = [];
  return {
    sink: { write: (text) => written.push(text) },
    document: () => {
      const parsed: unknown = JSON.parse(written.join(""));
      if (!isDocument(parsed)) throw new Error("The run wrote no envelope.");
      return parsed;
    },
  };
}

/**
 * Runs `anbase <argv> --json` in this process, through the same parser,
 * handlers and reporter as the terminal, and returns the envelope it would
 * print. Every stdout writer points at stderr while it runs, colour follows
 * the call's own `--color`/`--no-color`, and every command it starts is
 * killed when `signal` aborts.
 */
export async function runCliJson(
  argv: readonly string[],
  signal: AbortSignal = NEVER_ABORTS,
): Promise<EnvelopeDocument> {
  const line = scanArgv([JSON_FLAG, ...argv]);
  const { sink, document } = capture();
  const reporter = selectReporter(OUTPUT_MODE.json, {
    stdoutIsTTY: false,
    stdout: sink,
  });
  const reported = {
    reporter,
    command: () => envelopeCommandOf(line),
    lastResort: lastResortFor(OUTPUT_MODE.json, sink),
  };
  const io = { json: true };
  await withColors(colorEnabledFor(line), () =>
    withExecSignal(signal, () =>
      withStdoutOnStderr(() =>
        runReported(reported, () => runLine(line, io, reporter)),
      ),
    ),
  );
  return document();
}

/** Runs `work` once every earlier holder has finished, whatever it threw. */
export type Lock = <T>(work: () => Promise<T>) => Promise<T>;

/** One call at a time: commands share the process's stdout guard, prompts and working tree. */
export function createLock(): Lock {
  let queue: Promise<unknown> = Promise.resolve();
  return (work) => {
    const next = queue.then(work);
    queue = next.catch(() => undefined);
    return next;
  };
}
