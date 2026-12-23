import * as clack from "@clack/prompts";
import type { PromptsApi } from "../port";

/** Streams and an abort signal clack reads; omitted, clack uses the process's. */
export type PromptIo = NonNullable<Parameters<typeof clack.intro>[1]>;

export type DisplayApi = Pick<PromptsApi, "intro" | "outro" | "note">;

/** Messages print the same in every mode: only questions differ. */
export function clackDisplay(io?: PromptIo): DisplayApi {
  return {
    intro(message) {
      clack.intro(message, io);
    },
    outro(message) {
      clack.outro(message, io);
    },
    note(message, title) {
      clack.note(message, title, io);
    },
  };
}
