import { writeSync } from "node:fs";
import {
  ENVELOPE_VERSION,
  type Envelope,
  errorObject,
  serializeEnvelope,
} from "../envelope";
import type { Reporter } from "../reporter";

export interface TextSink {
  write(text: string): void;
}

const STDOUT_FD = 1;
const PIPE_FULL_CODE = "EAGAIN";
const PIPE_FULL_WAIT_MS = 1;

function isPipeFull(err: unknown): boolean {
  return err instanceof Error && "code" in err && err.code === PIPE_FULL_CODE;
}

/**
 * Synchronous, because the CLI calls process.exit right after and an async
 * write to a pipe loses what has not flushed. Reading process.stdout.isTTY
 * makes fd 1 non-blocking, so one writeSync stops at the pipe's 64 KiB and
 * returns a short count, or throws EAGAIN while the reader catches up: write
 * until every byte is out.
 */
export function writeAll(fd: number, text: string): void {
  const bytes = Buffer.from(text);
  let offset = 0;
  while (offset < bytes.length) {
    try {
      offset += writeSync(fd, bytes, offset);
    } catch (err) {
      if (!isPipeFull(err)) throw err;
      Bun.sleepSync(PIPE_FULL_WAIT_MS);
    }
  }
}

const stdoutSink: TextSink = {
  write(text) {
    writeAll(STDOUT_FD, text);
  },
};

/** Writes exactly one envelope to stdout per run; a second one is a bug. */
export function createJsonReporter(options: {
  pretty: boolean;
  stdout?: TextSink;
}): Reporter {
  const out = options.stdout ?? stdoutSink;
  let written = false;

  function emit(envelope: Envelope): void {
    if (written)
      throw new Error("The JSON reporter already wrote this run's envelope.");
    const document = serializeEnvelope(envelope, { pretty: options.pretty });
    written = true;
    out.write(`${document}\n`);
  }

  return {
    succeed(command, result) {
      emit({ v: ENVELOPE_VERSION, ok: true, command, data: result.data });
    },
    fail(command, error, data) {
      emit({
        v: ENVELOPE_VERSION,
        ok: false,
        command,
        error: errorObject(error),
        data,
      });
    },
  };
}
