import type { RecordedBefore } from "../../answers";
import { withRootEnv } from "../paths";

/**
 * `local`: `start` loads the root .env and binds the web port, like `dev`.
 * `stock`: create-next-app's bare `next start`, which binds `$PORT` (else
 * next's own default), for a host that assigns the port.
 */
export const START_SCRIPT_MODE = { local: "local", stock: "stock" } as const;
export const START_SCRIPT_MODES = Object.values(START_SCRIPT_MODE);
export type StartScriptMode =
  (typeof START_SCRIPT_MODE)[keyof typeof START_SCRIPT_MODE];

export const START_SCRIPT_ANSWER = "startScript";
export const DEFAULT_START_SCRIPT: StartScriptMode = START_SCRIPT_MODE.local;

/** client before 0.4.0 left create-next-app's `start` as it was. */
export const START_SCRIPT_RECORDED_BEFORE: RecordedBefore<string> = {
  version: "0.4.0",
  value: START_SCRIPT_MODE.stock,
};

const STOCK = {
  dev: "next dev",
  build: "next build",
  start: "next start",
} as const;

export interface ManagedScript {
  readonly name: string;
  /** Values that are still anbase's or create-next-app's, so ours to rewrite. */
  readonly replaceable: readonly (string | undefined)[];
  readonly value: string;
}

export interface ManagedScriptsInput {
  readonly webPort: number;
  /** The web port the project's files were last rendered with, when known and different from `webPort`. */
  readonly previousWebPort?: number;
  readonly start: StartScriptMode;
  /** The ctx renders into an empty directory, where create-next-app never ran. */
  readonly rendering: boolean;
}

// Next reads .env* only from its own directory and turbo loads none, so
// `dev` and `build` load the workspace-root .env for its NEXT_PUBLIC_*
// values. That also exposes the backend's PORT, which `next dev -p` and
// `next start -p` fall back to (next/dist/bin/next), so the web port is
// passed explicitly. An absent `dev`/`build` is written too: `anbase
// upgrade` renders without running create-next-app, and a port-bearing
// script the render leaves out can never be updated when the ports change.
export function managedScripts(input: ManagedScriptsInput): ManagedScript[] {
  return [
    {
      name: "dev",
      replaceable: [
        ...stockValues(STOCK.dev),
        ...portedValues(STOCK.dev, input.previousWebPort),
      ],
      value: withRootEnv(`${STOCK.dev} -p ${input.webPort}`),
    },
    {
      name: "build",
      replaceable: stockValues(STOCK.build),
      value: withRootEnv(STOCK.build),
    },
    startScript(input),
  ];
}

function stockValues(stock: string): (string | undefined)[] {
  return [undefined, stock, withRootEnv(stock)];
}

/** The exact script anbase last rendered at `previousWebPort`, so a web port
 * change still recognizes its own prior render as ours - never a port a
 * project owner chose by hand, which this does not match. */
function portedValues(
  cmd: string,
  previousWebPort: number | undefined,
): string[] {
  if (previousWebPort === undefined) return [];
  return [withRootEnv(`${cmd} -p ${previousWebPort}`)];
}

// `stock` writes create-next-app's own `next start` only where that is what
// the project has (a render starts empty, so absent there means it); on
// disk a project that removed `start` keeps it removed.
function startScript(input: ManagedScriptsInput): ManagedScript {
  const local = withRootEnv(`${STOCK.start} -p ${input.webPort}`);
  const ported = portedValues(STOCK.start, input.previousWebPort);
  if (input.start === START_SCRIPT_MODE.local) {
    return {
      name: "start",
      replaceable: [...stockValues(STOCK.start), ...ported],
      value: local,
    };
  }
  const replaceable = input.rendering
    ? [undefined, local, ...ported]
    : [local, ...ported];
  return { name: "start", replaceable, value: STOCK.start };
}

export function resolveStartScript(value: unknown): StartScriptMode {
  const mode = START_SCRIPT_MODES.find((known) => known === value);
  return mode ?? DEFAULT_START_SCRIPT;
}
