import type { Ctx, DeepReadonly, Manifest } from "@anbase/scaffold";
import type { AnswerSpecs } from "../answers";

export const PORT_SLOTS = [
  "web",
  "api",
  "postgres",
  "redis",
  "preview",
  "apiPreview",
] as const;
export type PortSlot = (typeof PORT_SLOTS)[number];
export type Ports = Readonly<Record<PortSlot, number>>;

export const DEFAULT_PORTS: Ports = {
  web: 3000,
  api: 8080,
  postgres: 5432,
  redis: 6379,
  // wrangler dev's DEFAULT_LOCAL_PORT, which `opennextjs-cloudflare preview` runs.
  preview: 8787,
  apiPreview: 8788,
};

/**
 * Where each slot sits in `portBlock`. +5 and +6 are left to the port
 * registry's docs and admin slots, which no module generates.
 */
export const PORT_BLOCK_OFFSETS: Ports = {
  web: 0,
  api: 1,
  postgres: 2,
  redis: 3,
  preview: 4,
  apiPreview: 7,
};

/** The ports the datastore images listen on inside their own containers. */
export const CONTAINER_PORTS = {
  postgres: 5432,
  redis: 6379,
} as const;

export const DEFAULT_BIND_ADDRESS = "127.0.0.1";

const ALL_INTERFACES = "0.0.0.0";

/** Bind addresses a local URL reaches as `localhost`; any other address is its own URL host. */
const LOCALHOST_BIND_ADDRESSES: readonly string[] = [
  DEFAULT_BIND_ADDRESS,
  ALL_INTERFACES,
];

export const LOCALHOST = "localhost";
const MIN_PORT = 1024;
const MAX_PORT = 65535;
const BLOCK_SPAN = Math.max(...Object.values(PORT_BLOCK_OFFSETS)) + 1;
const MAX_BLOCK = MAX_PORT - (BLOCK_SPAN - 1);

const IPV4_OCTET = "(25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)";
const IPV4 = new RegExp(`^${IPV4_OCTET}(\\.${IPV4_OCTET}){3}$`);

export type PortAnswerKey = `${PortSlot}Port`;

export interface BaseAnswers
  extends Record<string, unknown>,
    Partial<Record<PortAnswerKey, number>> {
  portBlock?: number;
  bindAddress?: string;
}

function portAnswerKey(slot: PortSlot): PortAnswerKey {
  return `${slot}Port`;
}

function slotAnswerSpecs(): AnswerSpecs {
  const specs: Record<string, AnswerSpecs[string]> = {};
  for (const slot of PORT_SLOTS) {
    specs[portAnswerKey(slot)] = {
      kind: "integer",
      min: MIN_PORT,
      max: MAX_PORT,
      description: `Host port for ${slot}, overriding portBlock (default: ${DEFAULT_PORTS[slot]}).`,
    };
  }
  return specs;
}

/** Where each slot sits in a port block, as "+0 web, +1 api, ...". */
export const PORT_BLOCK_LAYOUT = PORT_SLOTS.map(
  (slot) => `+${PORT_BLOCK_OFFSETS[slot]} ${slot}`,
).join(", ");

export const PORT_ANSWER_SPECS: AnswerSpecs = {
  portBlock: {
    kind: "integer",
    min: MIN_PORT,
    max: MAX_BLOCK,
    description: `First of ${BLOCK_SPAN} consecutive host ports: ${PORT_BLOCK_LAYOUT} (default: each slot's own default).`,
  },
  ...slotAnswerSpecs(),
  bindAddress: {
    kind: "text",
    pattern: IPV4,
    format: "an IPv4 address",
    description: `Host address compose publishes ports on and local URLs point at; ${ALL_INTERFACES} is every interface (default: ${DEFAULT_BIND_ADDRESS}).`,
    default: DEFAULT_BIND_ADDRESS,
  },
};

function checkedPort(
  key: string,
  value: unknown,
  min: number,
  max: number,
): number {
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new Error(`base: ${key} must be an integer, not ${String(value)}.`);
  }
  if (value < min || value > max) {
    throw new Error(
      `base: ${key} must be from ${min} to ${max}, not ${value}.`,
    );
  }
  return value;
}

function blockPorts(block: number): Record<PortSlot, number> {
  const ports = { ...DEFAULT_PORTS };
  for (const slot of PORT_SLOTS) {
    ports[slot] = block + PORT_BLOCK_OFFSETS[slot];
  }
  return ports;
}

function assertDistinct(ports: Ports): void {
  const seen = new Map<number, PortSlot>();
  for (const slot of PORT_SLOTS) {
    const other = seen.get(ports[slot]);
    if (other) {
      throw new Error(
        `base: ${other} and ${slot} both resolve to port ${ports[slot]}.`,
      );
    }
    seen.set(ports[slot], slot);
  }
}

/**
 * Answers come back untyped from the manifest, so every value is checked
 * here rather than trusted from the `--answer` parser.
 */
export function resolvePorts(
  answers: Readonly<Record<string, unknown>>,
): Ports {
  const ports =
    answers.portBlock === undefined
      ? { ...DEFAULT_PORTS }
      : blockPorts(
          checkedPort("portBlock", answers.portBlock, MIN_PORT, MAX_BLOCK),
        );
  for (const slot of PORT_SLOTS) {
    const key = portAnswerKey(slot);
    const override = answers[key];
    if (override !== undefined) {
      ports[slot] = checkedPort(key, override, MIN_PORT, MAX_PORT);
    }
  }
  assertDistinct(ports);
  return ports;
}

export function resolveBindAddress(
  answers: Readonly<Record<string, unknown>>,
): string {
  const address = answers.bindAddress ?? DEFAULT_BIND_ADDRESS;
  if (typeof address !== "string" || !IPV4.test(address)) {
    throw new Error(
      `base: bindAddress must be an IPv4 address, not ${String(address)}.`,
    );
  }
  return address;
}

/** What the port resolvers read: a ctx or a read-only project view. */
type ManifestHolder = { readonly manifest: DeepReadonly<Manifest> };

function baseAnswers(
  ctx: ManifestHolder,
): DeepReadonly<Record<string, unknown>> {
  return ctx.manifest.modules.base?.answers ?? {};
}

/** Every module that generates a port reads it here, off base's recorded answers. */
export function projectPorts(ctx: ManifestHolder): Ports {
  return resolvePorts(baseAnswers(ctx));
}

/** The host a local URL reaches the published ports on, following the bindAddress answer. */
export function localHost(ctx: ManifestHolder): string {
  return answeredHost(baseAnswers(ctx));
}

/** `localHost` for base itself, whose answers are not recorded until it has applied. */
export function answeredHost(
  answers: Readonly<Record<string, unknown>>,
): string {
  const address = resolveBindAddress(answers);
  return LOCALHOST_BIND_ADDRESSES.includes(address) ? LOCALHOST : address;
}

export function localUrl(
  ctx: ManifestHolder,
  port: number,
  scheme = "http",
): string {
  return `${scheme}://${localHost(ctx)}:${port}`;
}

/** A compose short-syntax `IP:HOST_PORT:CONTAINER_PORT` mapping. */
export function publishedPort(
  ctx: Ctx,
  hostPort: number,
  containerPort: number,
): string {
  return `${resolveBindAddress(baseAnswers(ctx))}:${hostPort}:${containerPort}`;
}
