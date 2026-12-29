"use client";
import { useState } from "react";
import { ControlsDemo } from "@/components/demos/components";
import { DurableDemo } from "@/components/demos/durable";
import { FormDemo } from "@/components/demos/forms";
import { TableDemo } from "@/components/demos/table";
import { cn } from "@/lib/cn";
import { START_THEME, ThemeStudio } from "./theme-studio";

const SCENE = [
  { id: "table", node: <TableDemo />, className: "lg:col-span-2" },
  { id: "form", node: <FormDemo />, className: "" },
  { id: "controls", node: <ControlsDemo />, className: "" },
  { id: "job", node: <DurableDemo />, className: "lg:col-span-2" },
];

/** The components, restyled live by a few tokens. */
export function ThemeDemo() {
  const [theme, setTheme] = useState(START_THEME);

  return (
    <section className="grid gap-3 lg:grid-cols-[22rem_minmax(0,1fr)]">
      <ThemeStudio theme={theme} onChange={setTheme} />
      <div
        data-density={theme.density}
        className="grid min-w-0 content-stretch gap-3 lg:grid-cols-2"
      >
        {SCENE.map(({ id, node, className }) => (
          <div
            key={id}
            className={cn(
              "flex min-w-0 items-center justify-center rounded-block bg-panel p-4.5",
              className,
            )}
          >
            {node}
          </div>
        ))}
      </div>
    </section>
  );
}
