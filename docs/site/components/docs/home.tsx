import Link from "next/link";
import { SnippetBlock } from "@/components/code/package-block";
import type { SideItem } from "@/components/docs/panes";
import { PackageIcon } from "@/components/package-icon";
import { AGENT_SNIPPETS } from "@/lib/agents";
import { AREAS } from "@/lib/packages";
import { startCommand } from "@/lib/shared";
import { INSTALL, type Snippet } from "@/lib/snippets";

const START: Snippet[] = [
  {
    file: "New project",
    lang: "bash",
    steps: [
      { title: "Create it", code: startCommand },
      { title: "Install and set up", code: INSTALL },
      { title: "Run it", code: "bun run dev" },
    ],
  },
  {
    file: "Existing",
    lang: "bash",
    steps: [
      { title: "Wire the project", code: "bunx @anbase/cli add anbase" },
      { title: "Or take one package", code: "bun add @anbase/logger" },
    ],
  },
  ...AGENT_SNIPPETS,
];

export const HOME_ITEMS: SideItem[] = AREAS.map((area) => ({
  title: area.name,
  href: `#${area.id}`,
}));

export function DocsHome() {
  return (
    <>
      <header className="grid items-start gap-5 rounded-block bg-tone p-5 md:p-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div>
          <h1 className="text-[2.6rem] leading-none font-extrabold tracking-tighter">
            Docs
          </h1>
          <p className="mt-2 text-[17px] leading-snug">
            Start a project, add packages to one you have, or connect your AI
            agent.
          </p>
          <p className="mt-3 text-[15px]">
            You need{" "}
            <a
              href="https://bun.com"
              className="font-semibold text-link underline underline-offset-4"
            >
              Bun
            </a>{" "}
            1.4 or later.
          </p>
        </div>
        <SnippetBlock files={START} />
      </header>
      {AREAS.map((area) => (
        <section key={area.id}>
          <h2
            id={area.id}
            className="mt-7 mb-2 scroll-mt-4 text-xl font-extrabold tracking-tight"
          >
            {area.name}
          </h2>
          <ul className="grid gap-2 sm:grid-cols-2">
            {area.entries.map((entry) => (
              <li key={entry.id}>
                <Link
                  href={entry.href}
                  className="flex h-full items-start gap-3 rounded-block bg-panel p-3 hover:bg-tone"
                >
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-tone text-link">
                    <PackageIcon id={entry.id} />
                  </span>
                  <span className="min-w-0">
                    <b className="block leading-tight">{entry.name}</b>
                    <span className="text-sm leading-snug text-soft">
                      {entry.text}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
