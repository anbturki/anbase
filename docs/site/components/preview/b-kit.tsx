"use client";
import {
  Anchor,
  Archive,
  BadgeAlert,
  Box,
  Braces,
  ChartLine,
  CircleUser,
  Clock,
  Component,
  Database,
  Fence,
  FileKey,
  Fish,
  Gauge,
  Grid3x3,
  HeartPulse,
  KeyRound,
  Layers,
  Link2,
  type LucideIcon,
  Mail,
  PanelsTopLeft,
  PenLine,
  Plug,
  Puzzle,
  Repeat,
  Route,
  ScrollText,
  Search,
  Server,
  Settings2,
  Shapes,
  ShieldCheck,
  Signpost,
  SwatchBook,
  Table2,
  Terminal,
  TextCursorInput,
  Wrench,
} from "lucide-react";
import { useState } from "react";
import { CopyBtn } from "./code-tabs";
import { AREA_IDS, PACKAGES, PEERS } from "./data";

const ICONS: Record<string, LucideIcon> = {
  ui: SwatchBook,
  hooks: Anchor,
  primitives: Shapes,
  components: Component,
  forms: TextCursorInput,
  table: Table2,
  "block-editor": PenLine,
  query: Search,
  next: PanelsTopLeft,
  "auth-ui": CircleUser,
  elysia: Server,
  "rate-limit": Gauge,
  "version-gate": Fence,
  mcp: Plug,
  cli: Terminal,
  scaffold: Layers,
  errors: BadgeAlert,
  logger: ScrollText,
  env: Braces,
  config: Settings2,
  extend: Puzzle,
  analytics: ChartLine,
  "reverse-proxy": Route,
  slug: Fish,
  "tool-provider": Wrench,
  banner: Signpost,
  auth: KeyRound,
  crypto: FileKey,
  "sent-links": Link2,
  egress: ShieldCheck,
  db: Database,
  audit: Archive,
  resource: Grid3x3,
  storage: Box,
  cache: Repeat,
  durable: Clock,
  supervision: HeartPulse,
  email: Mail,
};
export function Part({ id, size = 30 }: { id: string; size?: number }) {
  const I = ICONS[id] ?? Box;
  return <I size={size} strokeWidth={2.2} aria-hidden="true" />;
}
export function Kit() {
  const [kit, setKit] = useState<string[]>(["cache", "forms"]);
  const all = [...new Set(kit.flatMap((k) => [k, ...(PEERS[k] ?? [])]))];
  const cmd = all.length
    ? `bun add ${all.map((k) => `@anbase/${k}`).join(" ")}`
    : "bunx @anbase/cli init my-app";
  const flip = (id: string) =>
    setKit((k) => (k.includes(id) ? k.filter((x) => x !== id) : [...k, id]));
  return (
    <>
      <div className="b-top">
        <div>
          <h1>Clip off the packages you need</h1>
          <p>
            38 open source TypeScript packages, and a CLI that wires them into
            your app.
          </p>
        </div>
      </div>
      <div className="b-sprue">
        <div className="b-plate">anbase</div>
        {AREA_IDS.flatMap((a, i) =>
          PACKAGES.filter((p) => p.area === a).map((p, n) => (
            <button
              type="button"
              key={p.id}
              className="b-cell"
              aria-pressed={kit.includes(p.id)}
              onClick={() => flip(p.id)}
              title={p.text}
            >
              <span className="b-part">
                <Part id={p.id} />
              </span>
              <span className="b-name">{p.id}</span>
              <span className="b-num">
                {"ABCDEFG"[i]}
                {n + 1}
              </span>
            </button>
          )),
        )}
      </div>
      <div className="b-tray">
        <div className="b-parts">
          {kit.length ? (
            kit.map((k) => (
              <button
                type="button"
                key={k}
                onClick={() => flip(k)}
                aria-label={`Put ${k} back`}
              >
                <Part id={k} size={18} />
                {k}
              </button>
            ))
          ) : (
            <span>Your kit is empty. Start with a new project instead.</span>
          )}
        </div>
        <div className="b-cmd">
          <code>{cmd}</code>
          <CopyBtn text={cmd} className="b-copy" />
        </div>
      </div>
    </>
  );
}
