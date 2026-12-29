import Link from "next/link";
import { Block, Install } from "./code";
import { BY_ID, docHref, inArea, PACKAGES } from "./data";
import { PREVIEWS } from "./demo-of";
import { SNIPPETS } from "./snippets";

const METHODS: Record<string, [string, string][]> = {
  cache: [
    ["get", "Read a value"],
    ["set", "Store a value, with an optional time to live"],
    ["getOrSet", "Read, or produce and store it once"],
    ["has", "Check for a key"],
    ["delete", "Remove a key"],
    ["close", "Release the store"],
  ],
  "rate-limit": [
    ["admit", "Count a request and say whether it may pass"],
    ["reset", "Forget a key"],
  ],
  durable: [
    ["run", "Run a job now"],
    ["register", "Add jobs this process serves"],
    ["dispatch", "Start a job by event name"],
    ["sendEvent", "Wake a job that is waiting"],
  ],
};
export function PkgDoc({ dir, id }: { dir: string; id: string }) {
  const p = BY_ID[id];
  if (!p) return null;
  const usedBy = PACKAGES.filter((x) => x.uses.includes(id));
  const list = inArea(p.area);
  const at = list.findIndex((x) => x.id === id);
  const [prev, next] = [list[at - 1], list[at + 1]];
  const rows = METHODS[id];
  return (
    <>
      <section id="use">
        <h2>Use</h2>
        {PREVIEWS[id] || SNIPPETS[id] ? (
          <Block id={id} />
        ) : (
          <p className="d-soft">
            See the <Link href={p.href}>full reference</Link>.
          </p>
        )}
      </section>
      <section id="install">
        <h2>Install</h2>
        <Install id={id} />
      </section>
      {rows ? (
        <section id="methods">
          <h2>Methods</h2>
          <table>
            <tbody>
              {rows.map(([m, t]) => (
                <tr key={m}>
                  <td>
                    <code>{m}</code>
                  </td>
                  <td>{t}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
      <section id="related">
        <h2>Related</h2>
        <dl className="d-rel">
          {p.uses.length ? (
            <>
              <dt>Uses</dt>
              <dd>
                {p.uses.map((u) => (
                  <Link key={u} href={docHref(dir, u)}>
                    {u}
                  </Link>
                ))}
              </dd>
            </>
          ) : null}
          {usedBy.length ? (
            <>
              <dt>Used by</dt>
              <dd>
                {usedBy.map((u) => (
                  <Link key={u.id} href={docHref(dir, u.id)}>
                    {u.id}
                  </Link>
                ))}
              </dd>
            </>
          ) : null}
          <dt>More</dt>
          <dd>
            <Link href={p.href}>Full reference</Link>
            <a href={`https://www.npmjs.com/package/@anbase/${id}`}>npm</a>
            <a
              href={`https://github.com/anbturki/anbase/tree/main/packages/${id}`}
            >
              Source
            </a>
          </dd>
        </dl>
      </section>
      <nav className="d-next" aria-label="Next pages">
        {prev ? (
          <Link href={docHref(dir, prev.id)}>
            <span>Previous</span>
            <b>{prev.id}</b>
          </Link>
        ) : (
          <i />
        )}
        {next ? (
          <Link href={docHref(dir, next.id)}>
            <span>Next</span>
            <b>{next.id}</b>
          </Link>
        ) : (
          <i />
        )}
      </nav>
    </>
  );
}
export const tocOf = (id: string) =>
  [
    ["use", "Use"],
    ["install", "Install"],
    ...(METHODS[id] ? [["methods", "Methods"]] : []),
    ["related", "Related"],
  ] as [string, string][];
