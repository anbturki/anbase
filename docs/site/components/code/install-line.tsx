"use client";
import { useState } from "react";
import { CopyButton } from "./copy-button";

const MANAGERS = ["bun", "npm", "pnpm"] as const;
type Manager = (typeof MANAGERS)[number];

const ADD: Record<Manager, string> = {
  bun: "bun add",
  npm: "npm install",
  pnpm: "pnpm add",
};

/** One line: the command, a package manager choice and a copy button. */
export function InstallLine({ names }: { names: string }) {
  const [manager, setManager] = useState<Manager>("bun");
  const command = `${ADD[manager]} ${names}`;
  return (
    <CommandLine command={command}>
      <fieldset className="flex shrink-0">
        <legend className="sr-only">Package manager</legend>
        {MANAGERS.map((name) => (
          <button
            key={name}
            type="button"
            aria-pressed={name === manager}
            onClick={() => setManager(name)}
            className="px-1.5 py-1 font-semibold text-soft aria-pressed:text-link"
          >
            {name}
          </button>
        ))}
      </fieldset>
    </CommandLine>
  );
}

export function CommandLine({
  command,
  children,
}: {
  command: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 rounded-block bg-panel py-1.5 pr-1.5 pl-4 text-[13px]">
      <code className="min-w-0 flex-1 basis-48 overflow-x-auto py-1 font-mono whitespace-nowrap [scrollbar-width:none]">
        {command}
      </code>
      <div className="flex items-center gap-1">
        {children}
        <CopyButton text={command} className="text-soft hover:bg-tone" />
      </div>
    </div>
  );
}
