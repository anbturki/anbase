import Link from "next/link";
import type { CSSProperties } from "react";
import {
  AREA_IDS,
  AREA_NAMES,
  BY_ID,
  docHref,
  inArea,
  PACKAGES,
} from "@/components/preview/data";
import { PkgDoc, tocOf } from "@/components/preview/pkg-doc";

const line = (a: string) =>
  ({ "--line": `var(--l-${a})`, "--on": `var(--on-${a})` }) as CSSProperties;
export const dynamicParams = false;
export const generateStaticParams = () => PACKAGES.map((p) => ({ id: p.id }));
export default async function P({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const p = BY_ID[id];
  if (!p) return null;
  const cur = (x: string) => (x === id ? "page" : undefined);
  return (
    <div className="a-docs">
      <nav className="a-side" aria-label="Docs">
        {AREA_IDS.map((a) => (
          <div key={a} style={line(a)}>
            <h3>{AREA_NAMES[a]}</h3>
            <ul>
              {inArea(a).map((q) => (
                <li key={q.id}>
                  <Link href={docHref("a", q.id)} aria-current={cur(q.id)}>
                    {q.id}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
      <article data-line className="a-art" style={line(p.area)}>
        <header className="a-head">
          <h1>{p.id}</h1>
          <p>{p.text}.</p>
          <div className="a-strip">
            {inArea(p.area).map((q) => (
              <Link
                key={q.id}
                href={docHref("a", q.id)}
                aria-current={cur(q.id)}
                title={q.id}
              >
                <span>{q.id}</span>
              </Link>
            ))}
          </div>
          <small>
            @anbase/{p.id} {p.version}
          </small>
        </header>
        <PkgDoc dir="a" id={id} />
      </article>
      <aside className="a-toc">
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
