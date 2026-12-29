import Link from "next/link";
import { hasExample, PackageBlock } from "@/components/code/package-block";
import { ThemeDemo } from "@/components/demos/theme";
import { findPackage, PACKAGES, type Package } from "@/lib/packages";

const THEMED = "ui";
const H2 = "mt-6 mb-2 scroll-mt-4 text-xl font-extrabold tracking-tight";

function relatedRows(pkg: Package) {
  const usedBy = PACKAGES.filter((other) => other.uses.includes(pkg.id));
  return [
    { name: "Uses", ids: pkg.uses },
    { name: "Used by", ids: usedBy.map((other) => other.id) },
  ].filter((row) => row.ids.length > 0);
}

/** What a reader needs first: a live preview and the related packages. */
export function PackageTop({ pkg }: { pkg?: Package }) {
  if (!pkg) return null;
  const rows = relatedRows(pkg);
  return (
    <>
      {hasExample(pkg.id) ? (
        <section>
          <h2 id="example" className={H2}>
            Example
          </h2>
          <PackageBlock id={pkg.id} />
        </section>
      ) : null}
      {pkg.id === THEMED ? (
        <section>
          <h2 id="theme" className={H2}>
            Theme
          </h2>
          <ThemeDemo />
        </section>
      ) : null}
      {rows.length > 0 ? (
        <dl
          id="related"
          className="mt-4 grid grid-cols-[4.5rem_minmax(0,1fr)] gap-y-1 text-sm"
        >
          {rows.map((row) => (
            <div key={row.name} className="contents">
              <dt className="text-soft">{row.name}</dt>
              <dd className="flex flex-wrap gap-x-4 gap-y-1">
                {row.ids.map((id) => (
                  <Link
                    key={id}
                    href={findPackage(id)?.href ?? "/docs"}
                    className="font-semibold hover:text-link"
                  >
                    {id}
                  </Link>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
    </>
  );
}
