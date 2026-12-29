import Link from "next/link";
import type { ReactNode } from "react";
import { Block } from "./code";
import {
  AREA_IDS,
  AREA_NAMES,
  type AreaId,
  BY_ID,
  docHref,
  inArea,
} from "./data";
import { PkgDoc, tocOf } from "./pkg-doc";
import { SearchButton, ThemeToggle } from "./theme-toggle";
import "./base.css";
export function Bar({ dir, mark }: { dir: string; mark: ReactNode }) {
  return (
    <header className="k-bar">
      <Link href={`/preview/${dir}/`}>{mark}anbase</Link>
      <Link href={docHref(dir, "cache")}>Docs</Link>
      <a href="https://github.com/anbturki/anbase">GitHub</a>
      <SearchButton className="k-search" />
      <ThemeToggle className="k-icon" />
    </header>
  );
}
const MODS: [AreaId, string[]][] = [
  ["frontend", ["table", "forms"]],
  ["http", ["rate-limit"]],
  ["foundation", ["errors"]],
  ["data", ["cache"]],
  ["background", ["durable"]],
  ["security", ["egress"]],
  ["tooling", ["cli"]],
];
export function Mods({ dir }: { dir: string }) {
  return (
    <div className="k-mods">
      {MODS.map(([a, f]) => (
        <section
          key={a}
          className={`k-mod m-${a}${f.length > 1 ? " wide" : ""}`}
        >
          <h2>{AREA_NAMES[a]}</h2>
          <ul>
            {inArea(a).map((q) => (
              <li key={q.id}>
                <Link href={docHref(dir, q.id)}>{q.id}</Link>
              </li>
            ))}
          </ul>
          {f.length > 1 ? (
            <div>
              {f.map((x) => (
                <Block key={x} id={x} />
              ))}
            </div>
          ) : (
            <Block id={f[0] ?? ""} />
          )}
        </section>
      ))}
    </div>
  );
}
export function Docs({
  dir,
  id,
  art,
}: {
  dir: string;
  id: string;
  art?: ReactNode;
}) {
  const p = BY_ID[id];
  if (!p) return null;
  return (
    <div className="k-docs">
      <nav className="k-side" aria-label="Docs">
        {AREA_IDS.map((a) => (
          <div key={a}>
            <h3>{AREA_NAMES[a]}</h3>
            {inArea(a).map((q) => (
              <Link
                key={q.id}
                href={docHref(dir, q.id)}
                aria-current={q.id === id ? "page" : undefined}
              >
                {q.id}
              </Link>
            ))}
          </div>
        ))}
      </nav>
      <article className="k-art">
        <header className={`k-head m-${p.area}`}>
          <div>
            <h1>{p.id}</h1>
            <p>{p.text}.</p>
            <small>
              @anbase/{p.id} {p.version}
            </small>
          </div>
          {art}
        </header>
        <PkgDoc dir={dir} id={id} />
      </article>
      <aside className="k-toc">
        <b>On this page</b>
        {tocOf(id).map(([h, t]) => (
          <a key={h} href={`#${h}`}>
            {t}
          </a>
        ))}
      </aside>
    </div>
  );
}
