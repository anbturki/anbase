import Link from "next/link";
import { PackageBlock } from "@/components/code/package-block";
import { cn } from "@/lib/cn";
import { AREAS } from "@/lib/packages";

/** Which packages each area shows, in page order. */
const SHOWN = [
  { area: "http-service", examples: ["rate-limit"] },
  { area: "data", examples: ["cache"] },
  { area: "background-work", examples: ["durable"] },
  { area: "security", examples: ["egress"] },
  { area: "foundation", examples: ["errors"] },
  { area: "tooling", examples: ["cli"] },
  { area: "frontend", examples: ["table", "forms"] },
];

export function Areas() {
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {SHOWN.map(({ area: id, examples }) => {
        const area = AREAS.find((candidate) => candidate.id === id);
        if (!area) return null;
        const wide = examples.length > 1;
        return (
          <section
            key={id}
            className={cn(
              "flex min-w-0 flex-col gap-3 rounded-block bg-tone p-4",
              wide && "md:col-span-2",
            )}
          >
            <h2 className="text-2xl font-extrabold tracking-tight">
              {area.name}
            </h2>
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[15px] font-semibold">
              {area.entries.map((entry) => (
                <li key={entry.id}>
                  <Link
                    href={entry.href}
                    className="underline-offset-4 hover:underline"
                  >
                    {entry.name}
                  </Link>
                </li>
              ))}
            </ul>
            <div className={cn("grid flex-1 gap-3", wide && "md:grid-cols-2")}>
              {examples.map((example) => (
                <PackageBlock key={example} id={example} />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
