import Link from "next/link";
import type { Entry } from "@/lib/packages";

type Step = Pick<Entry, "name" | "href">;

function Neighbour({ label, entry }: { label: string; entry?: Step }) {
  if (!entry) return <span />;
  return (
    <Link
      href={entry.href}
      className="min-w-0 rounded-block bg-tone px-4 py-3 font-bold break-words last:text-right hover:text-link"
    >
      <span className="block text-[13px] font-medium text-soft">{label}</span>
      {entry.name}
    </Link>
  );
}

export function PageFooter({ before, after }: { before?: Step; after?: Step }) {
  return (
    <nav aria-label="Next pages" className="mt-10 grid grid-cols-2 gap-3">
      <Neighbour label="Previous" entry={before} />
      <Neighbour label="Next" entry={after} />
    </nav>
  );
}
