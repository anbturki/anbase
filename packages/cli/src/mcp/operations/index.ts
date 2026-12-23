import { addComponents } from "./components";
import { eject, reattach, upstream } from "./packages";
import { add, init, remove, upgrade } from "./project";
import { answerSchema, doctor, listModules } from "./read";
import type { AnyOperation } from "./types";

/** Every operation the server exposes, in the order its tools are listed: cheapest reads first. */
export const OPERATIONS: readonly AnyOperation[] = [
  listModules,
  answerSchema,
  doctor,
  init,
  add,
  remove,
  upgrade,
  addComponents,
  eject,
  upstream,
  reattach,
];

export type { AnyOperation } from "./types";
export { DIRECTORY_ARGS } from "./types";
