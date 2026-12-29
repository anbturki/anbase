import { MarkdownCopyButton } from "fumadocs-ui/layouts/docs/page";
import Link from "next/link";
import { CommandLine, InstallLine } from "@/components/code/install-line";
import { type Entry, findPackage, SETUP_COMMANDS } from "@/lib/packages";
import {
  docsContentRoute,
  docsRoute,
  gitConfig,
  githubUrl,
} from "@/lib/shared";
import type { Topic } from "@/lib/topics";

const LINK = "hover:text-link";

function Install({ id }: { id: string }) {
  const command = SETUP_COMMANDS[id];
  if (command) return <CommandLine command={command} />;
  const pkg = findPackage(id);
  return pkg ? <InstallLine names={pkg.installs.join(" ")} /> : null;
}

function CopyMarkdown({ href }: { href: string }) {
  return (
    <MarkdownCopyButton
      markdownUrl={`${docsContentRoute}${href.slice(docsRoute.length)}/content.md`}
      className="border-0 bg-transparent p-0 text-[13.5px] font-medium text-soft shadow-none hover:bg-transparent hover:text-link [&_svg]:hidden"
    />
  );
}

export function PageHead({ entry }: { entry: Entry }) {
  const { id } = entry;
  const pkg = findPackage(id);

  return (
    <header className="pt-1">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <h1 className="text-4xl leading-none font-extrabold tracking-tighter break-words">
          {entry.name}
        </h1>
        <div className="flex flex-wrap items-center gap-x-4 text-[13.5px] font-medium text-soft">
          {pkg ? (
            <>
              <a
                className={LINK}
                href={`https://www.npmjs.com/package/@anbase/${id}`}
              >
                {pkg.version}
              </a>
              <a
                className={LINK}
                href={`${githubUrl}/tree/${gitConfig.branch}/packages/${id}`}
              >
                Source
              </a>
            </>
          ) : null}
          <CopyMarkdown href={entry.href} />
        </div>
      </div>
      <p className="mt-2 mb-4 text-[17px] leading-snug text-soft">
        {entry.text}.
      </p>
      <Install id={id} />
    </header>
  );
}

export function TopicHead({ topic, parent }: { topic: Topic; parent: Entry }) {
  return (
    <header className="pt-1 pb-5">
      <div className="flex items-baseline justify-between gap-4">
        <Link
          href={parent.href}
          className="text-sm font-semibold text-link hover:underline"
        >
          {parent.name}
        </Link>
        <CopyMarkdown href={topic.href} />
      </div>
      <h1 className="mt-1 text-3xl leading-tight font-extrabold tracking-tight break-words">
        {topic.title}
      </h1>
    </header>
  );
}
