import Link from "next/link";
import type { CSSProperties } from "react";
import { Block, Code } from "@/components/preview/code";
import { AREA_IDS, AREA_NAMES, inArea } from "@/components/preview/data";

const line = (a: string) =>
  ({ "--line": `var(--l-${a})`, "--on": `var(--on-${a})` }) as CSSProperties;
const API = [
  ["get", "Read a value"],
  ["set", "Store a value, with an optional time to live"],
  ["getOrSet", "Read, or produce and store it once"],
  ["has", "Check for a key"],
  ["delete", "Remove a key"],
  ["close", "Release the store"],
];
export default function P() {
  return (
    <div className="a-docs">
      <nav className="a-side" aria-label="Docs">
        {AREA_IDS.map((a) => (
          <div key={a} style={line(a)}>
            <h3>{AREA_NAMES[a]}</h3>
            <ul>
              {inArea(a).map((q) => (
                <li key={q.id}>
                  <Link
                    href={q.href}
                    aria-current={q.id === "cache" ? "page" : undefined}
                  >
                    {q.id}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
      <article data-line className="a-art" style={line("data")}>
        <nav className="a-strip" aria-label="Data line">
          {inArea("data").map((q) => (
            <Link
              key={q.id}
              href={q.href}
              aria-current={q.id === "cache" ? "page" : undefined}
            >
              {q.id}
            </Link>
          ))}
        </nav>
        <h1>
          @anbase/cache <small>0.4.0</small>
        </h1>
        <p>
          A cache with memory and Redis stores. Reads that miss at the same time
          share one fetch.
        </p>
        <nav className="a-kind" aria-label="Cache">
          <Link href="#" aria-current="page">
            Start
          </Link>
          <Link href="#">Redis</Link>
          <Link href="#">Extend</Link>
          <Link href="#">Reference</Link>
        </nav>
        <Code
          files={[
            {
              file: "bun",
              code: "bun add @anbase/cache @anbase/extend",
              lang: "bash",
            },
            {
              file: "npm",
              code: "npm install @anbase/cache @anbase/extend",
              lang: "bash",
            },
          ]}
        />
        <h2>Read through the cache</h2>
        <Block id="cache" />
        <h2>Methods</h2>
        <table className="a-tbl">
          <thead>
            <tr>
              <th>Method</th>
              <th>What it does</th>
            </tr>
          </thead>
          <tbody>
            {API.map(([m, t]) => (
              <tr key={m}>
                <td>
                  <code>{m}</code>
                </td>
                <td>{t}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="a-facts">
          <div>
            <span>Uses</span>
            <b>extend</b>
          </div>
          <div>
            <span>Stores</span>
            <b>memory, Redis, Upstash</b>
          </div>
        </div>
        <div className="a-next">
          <Link href="#">
            Previous<b>storage</b>
          </Link>
          <Link href="#">
            Next<b>Redis</b>
          </Link>
        </div>
      </article>
      <aside className="a-toc">
        <b>On this page</b>
        <a href="#i" aria-current="true">
          Install
        </a>
        <a href="#t">Read through the cache</a>
        <a href="#m">Methods</a>
        <a href="#e">Extension points</a>
      </aside>
    </div>
  );
}
