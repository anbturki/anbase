import { WORKER_VALUE_SOURCES, type WorkerValueSource } from "./answers";
import type { DeployTarget } from "./constants";

/** A Worker variable or secret a deploy sets, and where its value comes from. */
export interface WorkerValue {
  readonly environment: string | undefined;
  readonly target: DeployTarget | undefined;
  readonly name: string;
  /** undefined: the GitHub variable or secret of that name, set by setup-ci from the environment. */
  readonly source: WorkerValueSource | undefined;
  readonly from: string | undefined;
}

export const WORKER_VALUE_SOURCE = {
  output: "output",
  var: "var",
  key: "key",
  value: "value",
} as const satisfies { readonly [K in WorkerValueSource]: K };

const SOURCE_SEPARATOR = "=";
const FROM_SEPARATOR = ":";

function sourceOf(text: string): WorkerValueSource | undefined {
  return WORKER_VALUE_SOURCES.find((source) => source === text);
}

/** `[<scope>:]<NAME>[=<source>:<from>]`; the scope is parsed as the deploy answers parse theirs. */
export function parseWorkerValue(
  entry: string,
  scoped: (text: string) => {
    readonly environment: string | undefined;
    readonly target: DeployTarget | undefined;
    readonly name: string;
  },
): WorkerValue {
  const at = entry.indexOf(SOURCE_SEPARATOR);
  const target = at === -1 ? entry : entry.slice(0, at);
  const name = scoped(target);
  if (at === -1) return { ...name, source: undefined, from: undefined };
  const rest = entry.slice(at + 1);
  const colon = rest.indexOf(FROM_SEPARATOR);
  return {
    ...name,
    source: sourceOf(rest.slice(0, colon)),
    from: rest.slice(colon + 1),
  };
}
