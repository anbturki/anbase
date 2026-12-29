import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { LineMap } from "@/components/preview/a-map";
import { Block } from "@/components/preview/code";
import {
  AREA_IDS,
  AREA_NAMES,
  type AreaId,
  docHref,
  inArea,
  PACKAGES,
} from "@/components/preview/data";

const line = (a: string) =>
  ({ "--line": `var(--l-${a})`, "--on": `var(--on-${a})` }) as CSSProperties;
const MODS: [AreaId, string[]][] = [
  ["frontend", ["table", "forms"]],
  ["http", ["rate-limit"]],
  ["foundation", ["errors"]],
  ["data", ["cache"]],
  ["background", ["durable"]],
  ["security", ["egress"]],
  ["tooling", ["cli"]],
];
export default function P() {
  const blocks: Record<string, ReactNode> = Object.fromEntries(
    PACKAGES.map((q) => [q.id, <Block key={q.id} id={q.id} />]),
  );
  return (
    <main>
      <LineMap blocks={blocks} />
      <div className="a-mods">
        {MODS.map(([a, feat]) => (
          <section
            key={a}
            data-line
            className={`a-mod${feat.length > 1 ? " wide" : ""}`}
            style={line(a)}
          >
            <header>
              <h2>{AREA_NAMES[a]}</h2>
              <span>{inArea(a).length} packages</span>
            </header>
            <ul>
              {inArea(a).map((q) => (
                <li key={q.id}>
                  <Link
                    href={docHref("a", q.id)}
                    title={q.text}
                    data-on={feat.includes(q.id)}
                  >
                    {q.id}
                  </Link>
                </li>
              ))}
            </ul>
            {feat.length > 1 ? (
              <div className="a-pair">
                {feat.map((id) => (
                  <Block key={id} id={id} />
                ))}
              </div>
            ) : (
              <Block id={feat[0] ?? ""} />
            )}
          </section>
        ))}
      </div>
      <footer className="a-foot">
        {AREA_IDS.map((a) => (
          <div key={a} style={line(a)}>
            <h3>{AREA_NAMES[a]}</h3>
            {inArea(a).map((q) => (
              <Link key={q.id} href={docHref("a", q.id)}>
                {q.id}
              </Link>
            ))}
          </div>
        ))}
      </footer>
    </main>
  );
}
