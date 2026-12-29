import Link from "next/link";
import type { Topic } from "@/lib/topics";

/** The small pages of a package, one row each. */
export function TopicList({ topics }: { topics: Topic[] }) {
  if (topics.length === 0) return null;
  return (
    <section>
      <h2
        id="topics"
        className="mt-6 mb-2 scroll-mt-4 text-xl font-extrabold tracking-tight"
      >
        Topics
      </h2>
      <ul className="grid gap-1.5 lg:grid-cols-2">
        {topics.map(({ id, title, note, href }) => (
          <li key={id} className="min-w-0">
            <Link
              href={href}
              className="flex h-full flex-col justify-center rounded-lg bg-bar px-3.5 py-2.5 leading-snug hover:bg-tone"
            >
              <span className="text-[15px] font-semibold break-words">
                {title}
              </span>
              {note ? (
                <span className="truncate text-[13px] text-soft">
                  {note.replace(/^\(|\)$/g, "")}
                </span>
              ) : null}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
