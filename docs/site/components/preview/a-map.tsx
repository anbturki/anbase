// biome-ignore-all lint/a11y/useSemanticElements: SVG groups and stops have no native element.
"use client";
import Link from "next/link";
import { type CSSProperties, type ReactNode, useState } from "react";
import { CopyBtn } from "./code-tabs";
import {
  AREA_NAMES,
  type AreaId,
  BY_ID,
  docHref,
  PACKAGES,
  PRESET_IDS,
  PRESETS,
  type PresetId,
} from "./data";

const X = (c: number) => 396 + c * 105;
type Side = "up" | "down";
const ROWS: Record<
  AreaId,
  {
    y: number;
    slot: number;
    start: number;
    end: number;
    side: Side;
    tag: number;
    stops: [string, number][];
  }
> = {
  frontend: {
    y: 46,
    slot: 0,
    start: 122,
    end: 9,
    side: "down",
    tag: 304,
    stops: [
      ["ui", 0],
      ["hooks", 1],
      ["primitives", 2],
      ["components", 3],
      ["forms", 4],
      ["table", 5],
      ["block-editor", 6],
      ["query", 7],
      ["next", 8],
      ["auth-ui", 9],
    ],
  },
  tooling: {
    y: 147,
    slot: 1,
    start: 128,
    end: 8,
    side: "up",
    tag: 1019,
    stops: [
      ["cli", 7],
      ["scaffold", 8],
    ],
  },
  http: {
    y: 160,
    slot: 2,
    start: 133,
    end: 4,
    side: "down",
    tag: 276,
    stops: [
      ["elysia", 1],
      ["rate-limit", 2],
      ["version-gate", 3],
      ["mcp", 4],
    ],
  },
  foundation: {
    y: 270,
    slot: 3,
    start: 138,
    end: 9,
    side: "down",
    tag: 200,
    stops: [
      ["errors", 0],
      ["logger", 1],
      ["env", 2],
      ["config", 3],
      ["extend", 4],
      ["analytics", 5],
      ["reverse-proxy", 6],
      ["slug", 7],
      ["tool-provider", 8],
      ["banner", 9],
    ],
  },
  security: {
    y: 366,
    slot: 4,
    start: 133,
    end: 8,
    side: "down",
    tag: 244,
    stops: [
      ["auth", 0],
      ["crypto", 2],
      ["sent-links", 6],
      ["egress", 8],
    ],
  },
  data: {
    y: 452,
    slot: 5,
    start: 128,
    end: 4,
    side: "down",
    tag: 302,
    stops: [
      ["cache", 0],
      ["storage", 1],
      ["db", 2],
      ["audit", 3],
      ["resource", 4],
    ],
  },
  background: {
    y: 532,
    slot: 6,
    start: 122,
    end: 3,
    side: "down",
    tag: 356,
    stops: [
      ["durable", 1],
      ["supervision", 2],
      ["email", 3],
    ],
  },
};
const TOOL_Y = 212;
const LINKS: [string, string][] = [
  ["elysia", "logger"],
  ["errors", "auth"],
  ["cli", "slug"],
  ["reverse-proxy", "sent-links"],
  ["crypto", "db"],
];
const ORDER = Object.keys(ROWS) as AreaId[];
const slotY = (s: number) => 270 + (s - 3) * 13;
function pos(id: string): [number, number] {
  const pkg = BY_ID[id];
  if (!pkg) return [0, 0];
  const row = ROWS[pkg.area];
  const col = row.stops.find((s) => s[0] === id)?.[1] ?? 0;
  return [X(col), pkg.area === "tooling" ? TOOL_Y : row.y];
}
function path(a: AreaId) {
  const r = ROWS[a];
  const s = slotY(r.slot);
  const d = Math.abs(r.y - s);
  let out = `M78 ${s} H${r.start} L${r.start + d} ${r.y}`;
  if (a === "tooling") {
    const bx = X(4) + 60;
    out += ` H${bx} L${bx + TOOL_Y - r.y} ${TOOL_Y}`;
  }
  return `${out} H${X(r.end)}`;
}
const linked = new Set(LINKS.flat());
export function LineMap({ blocks }: { blocks: Record<string, ReactNode> }) {
  const [preset, setPreset] = useState<PresetId | null>(null);
  const [stop, setStop] = useState("rate-limit");
  const lit = preset ? new Set(PRESETS[preset]) : null;
  const cmd = `bunx @anbase/cli init my-app${preset ? ` --preset ${preset}` : ""}`;
  const pkg = BY_ID[stop];
  const usedBy = PACKAGES.filter((x) => x.uses.includes(stop));
  return (
    <>
      <div className="a-top">
        <div>
          <h1>Take only the packages you need</h1>
          <p>
            anbase is 38 open source TypeScript packages, and a CLI that wires
            them into your app.
          </p>
        </div>
        <div className="a-ticket">
          <div className="a-cmd">
            <code>{cmd}</code>
            <CopyBtn text={cmd} className="a-copy" />
          </div>
          <div className="a-presets" role="group" aria-label="Preset">
            {PRESET_IDS.map((x) => (
              <button
                type="button"
                key={x}
                aria-pressed={preset === x}
                onClick={() => setPreset(preset === x ? null : x)}
              >
                {x}
              </button>
            ))}
            <span>
              {preset
                ? `${PRESETS[preset].length} packages`
                : "Pick a preset to see what it installs"}
            </span>
          </div>
        </div>
      </div>
      <div className="a-map">
        <svg
          viewBox="0 0 1440 575"
          role="group"
          aria-label="Map of the anbase packages"
        >
          {ORDER.map((a, i) => (
            <path
              key={a}
              d={path(a)}
              pathLength={1}
              className="a-line"
              data-dim={lit !== null}
              style={{ stroke: `var(--l-${a})`, animationDelay: `${i * 70}ms` }}
            />
          ))}
          {LINKS.map(([m, n]) => {
            const [x, y1] = pos(m);
            const y2 = pos(n)[1];
            const dim = lit !== null && !(lit.has(m) && lit.has(n));
            return (
              <g key={m + n} className="a-link" data-dim={dim}>
                <line x1={x} x2={x} y1={y1} y2={y2} />
                <line x1={x} x2={x} y1={y1} y2={y2} />
              </g>
            );
          })}
          <rect
            x="60"
            y="214"
            width="30"
            height="112"
            rx="15"
            className="a-origin"
          />
          <text x="75" y="350" textAnchor="middle" className="a-label">
            init
          </text>
          {ORDER.map((a) => {
            const r = ROWS[a];
            const y = a === "tooling" ? TOOL_Y : r.y;
            const w = AREA_NAMES[a].length * 6.9 + 16;
            return (
              <g key={a}>
                <rect
                  x={r.tag}
                  y={y - 11.5}
                  width={w}
                  height="23"
                  rx="4"
                  fill={`var(--l-${a})`}
                  stroke="var(--bg)"
                  strokeWidth="2"
                />
                <text
                  x={r.tag + w / 2}
                  y={y + 4.5}
                  textAnchor="middle"
                  className="a-tag"
                  fill={`var(--on-${a})`}
                >
                  {AREA_NAMES[a]}
                </text>
              </g>
            );
          })}
          {PACKAGES.map((q) => {
            const [x, y] = pos(q.id);
            const up = ROWS[q.area].side === "up";
            const dim = lit !== null && !lit.has(q.id);
            return (
              <g
                key={q.id}
                className="a-stop"
                data-dim={dim}
                data-on={q.id === stop}
                role="button"
                tabIndex={0}
                aria-pressed={q.id === stop}
                aria-label={`${q.id}: ${q.text}`}
                onClick={() => setStop(q.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setStop(q.id);
                  }
                }}
              >
                <rect
                  x={x - 22}
                  y={up ? y - 34 : y - 14}
                  width="100"
                  height="48"
                  fill="transparent"
                />
                <circle
                  cx={x}
                  cy={y}
                  r="7.5"
                  style={{ stroke: `var(--l-${q.area})` }}
                  data-link={linked.has(q.id)}
                />
                <text
                  x={linked.has(q.id) ? x + 12 : x - 8}
                  y={up ? y - 17 : y + 27}
                  className="a-label"
                >
                  {q.id}
                </text>
              </g>
            );
          })}
        </svg>
        {pkg ? (
          <section
            data-line
            className="a-dock"
            aria-label={pkg.id}
            style={
              {
                "--line": `var(--l-${pkg.area})`,
                "--on": `var(--on-${pkg.area})`,
              } as CSSProperties
            }
          >
            <header>
              <b>@anbase/{pkg.id}</b>
              <span>{pkg.version}</span>
            </header>
            <div className="a-dock-text">
              <p>{pkg.text}.</p>
              <p className="a-meta">
                {pkg.uses.length ? (
                  <span>Uses {pkg.uses.join(", ")}</span>
                ) : null}
                {usedBy.length ? (
                  <span>Used by {usedBy.map((u) => u.id).join(", ")}</span>
                ) : null}
              </p>
              <Link href={docHref("a", pkg.id)}>Open docs</Link>
            </div>
            <div key={stop}>{blocks[stop]}</div>
          </section>
        ) : null}
      </div>
    </>
  );
}
