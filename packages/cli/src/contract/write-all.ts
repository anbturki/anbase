import { writeSync } from "node:fs";

export const STDOUT_FD = 1;
const PIPE_FULL_CODE = "EAGAIN";
const PIPE_FULL_WAIT_MS = 1;

export function hasErrorCode(err: unknown, code: string): boolean {
  return err instanceof Error && "code" in err && err.code === code;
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
      if (!hasErrorCode(err, PIPE_FULL_CODE)) throw err;
      Bun.sleepSync(PIPE_FULL_WAIT_MS);
    }
  }
}
