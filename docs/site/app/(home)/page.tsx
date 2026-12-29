import type { Metadata } from "next";
import { Suspense } from "react";
import { CommandLine } from "@/components/code/install-line";
import { hasExample, PackageBlock } from "@/components/code/package-block";
import { Agents } from "@/components/home/agents";
import { Areas } from "@/components/home/areas";
import { OpenInAgent } from "@/components/home/open-in-agent";
import { PackagePicker, PickerView } from "@/components/home/package-picker";
import { JsonLd } from "@/components/json-ld";
import { pageMetadata } from "@/lib/metadata";
import { AREAS, findPackage, PACKAGES } from "@/lib/packages";
import {
  appDescription,
  appName,
  githubUrl,
  homeDescription,
  homeImageRoute,
  homeTitle,
  licenseUrl,
  pageUrl,
  startCommand,
  withBasePath,
} from "@/lib/shared";

export const metadata: Metadata = pageMetadata({
  route: "/",
  title: homeTitle,
  description: homeDescription,
  image: {
    path: withBasePath(homeImageRoute),
    alt: `${appName}: ${appDescription}`,
  },
  type: "website",
});

const STRUCTURED_DATA = [
  {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: appName,
    url: pageUrl("/"),
    description: appDescription,
  },
  {
    "@context": "https://schema.org",
    "@type": "SoftwareSourceCode",
    name: appName,
    description: appDescription,
    url: pageUrl("/"),
    codeRepository: githubUrl,
    programmingLanguage: "TypeScript",
    license: licenseUrl,
  },
];

const PICKER_AREAS = AREAS.map(({ id, name, entries }) => ({
  id,
  name,
  packages: entries.flatMap((entry) => {
    const found = findPackage(entry.id);
    if (!found) return [];
    const { id: name, text, installs, uses, version, href } = found;
    return [{ id: name, text, installs, uses, version, href }];
  }),
})).filter((area) => area.packages.length > 0);

const PICKER_EXAMPLES = Object.fromEntries(
  PACKAGES.filter(({ id }) => hasExample(id)).map(({ id }) => [
    id,
    <PackageBlock key={id} id={id} />,
  ]),
);

const PICKER = { areas: PICKER_AREAS, examples: PICKER_EXAMPLES };

export default function HomePage() {
  return (
    <main className="flex flex-1 flex-col gap-12 px-4 pt-2 pb-10 md:px-8">
      <JsonLd data={STRUCTURED_DATA} />
      <header className="mx-auto flex w-full max-w-3xl flex-col items-center gap-5 pt-8 text-center md:pt-14">
        <h1 className="text-[2.75rem] leading-none font-extrabold tracking-tighter text-balance md:text-6xl">
          Full-stack TypeScript, ready for your AI agent
        </h1>
        <p className="max-w-2xl text-lg leading-snug text-balance text-soft">
          {appName} is {PACKAGES.length} open source packages, a CLI that wires
          them into your app, and skills and MCP tools so your AI agent can do
          it for you.
        </p>
        <div className="w-full max-w-md text-left">
          <CommandLine command={startCommand} />
        </div>
        <OpenInAgent />
      </header>
      <Agents />
      <Suspense fallback={<PickerView {...PICKER} />}>
        <PackagePicker {...PICKER} />
      </Suspense>
      <Areas />
    </main>
  );
}
