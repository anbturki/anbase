import {
  ENVELOPE_VERSION,
  type Envelope,
  errorObject,
  serializeEnvelope,
} from "../envelope";
import type { Reporter } from "../reporter";
import { STDOUT_FD, writeAll } from "../write-all";

export interface TextSink {
  write(text: string): void;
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
