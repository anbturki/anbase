import Link from "next/link";
import { appDescription, appName, docsRoute, githubUrl } from "@/lib/shared";

const START_COMMAND = "bunx @anbase/cli init my-app";

const POINTS = [
  {
    title: "Packages, not a platform",
    text: "Take one or all of them. Each solves one concern, such as auth, storage or forms, with swappable adapters.",
  },
  {
    title: "Agent-first",
    text: "Every command has a dry run, JSON output and coded errors that name the next step. Every package ships its own docs.",
  },
  {
    title: "Your code stays yours",
    text: "The CLI creates the project and adds modules. Every generated file is yours to edit, and fixes arrive as package updates.",
  },
] as const;

export default function HomePage() {
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col justify-center gap-12 px-6 py-16">
      <div className="flex flex-col gap-6">
        <h1 className="text-4xl font-semibold tracking-tight">{appName}</h1>
        <p className="max-w-2xl text-lg text-fd-muted-foreground">
          {appDescription}
        </p>
        <pre className="overflow-x-auto rounded-lg bg-fd-muted px-4 py-3 text-sm">
          <code>{START_COMMAND}</code>
        </pre>
        <div className="flex flex-wrap gap-3 text-sm font-medium">
          <Link
            href={docsRoute}
            className="rounded-lg bg-fd-primary px-4 py-2 text-fd-primary-foreground"
          >
            Read the docs
          </Link>
          <a
            href={githubUrl}
            className="rounded-lg bg-fd-secondary px-4 py-2 text-fd-secondary-foreground"
          >
            View on GitHub
          </a>
        </div>
      </div>
      <ul className="grid gap-8 sm:grid-cols-3">
        {POINTS.map((point) => (
          <li key={point.title} className="flex flex-col gap-2">
            <h2 className="font-medium">{point.title}</h2>
            <p className="text-sm text-fd-muted-foreground">{point.text}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
