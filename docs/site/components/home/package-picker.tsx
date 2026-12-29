"use client";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { CopyButton } from "@/components/code/copy-button";
import { CommandLine } from "@/components/code/install-line";
import { PackageIcon } from "@/components/package-icon";
import type { Area, Package } from "@/lib/packages";
import { PRESET_IDS, PRESETS, type PresetId } from "@/lib/presets";
import { QUERY, useQuery, writeQuery } from "@/lib/query";

const START = ["cache", "forms"];

export type PickerPackage = Pick<
  Package,
  "id" | "text" | "installs" | "uses" | "version" | "href"
>;
type Examples = Record<string, ReactNode>;
export type PickerArea = Pick<Area, "id" | "name"> & {
  packages: PickerPackage[];
};

function sameSet(a: readonly string[], b: readonly string[]) {
  return a.length === b.length && a.every((id) => b.includes(id));
}

function presetOf(picked: string[]): PresetId | undefined {
  return PRESET_IDS.find((id) => sameSet(PRESETS[id], picked));
}

function commandFor(picked: PickerPackage[], preset: PresetId | undefined) {
  if (preset) return `bunx @anbase/cli init my-app --preset ${preset}`;
  const names = new Set(picked.flatMap((pkg) => pkg.installs));
  return `bun add ${[...names].join(" ")}`;
}

function setPicked(ids: readonly string[]) {
  writeQuery(QUERY.packages, ids.join(","), "replace");
}

type Props = { areas: PickerArea[]; examples: Examples };

export function PackagePicker(props: Props) {
  const query = useQuery(QUERY.packages);
  return <PickerView {...props} ids={query?.split(",") ?? START} />;
}

export function PickerView({
  areas,
  examples,
  ids = START,
}: Props & { ids?: string[] }) {
  const all = areas.flatMap((area) => area.packages);
  const picked = all.filter((pkg) => ids.includes(pkg.id));
  const pickedIds = picked.map((pkg) => pkg.id);
  const preset = presetOf(pickedIds);
  const command = commandFor(picked, preset);
  const [shownId, setShownId] = useState(START[0]);
  const shown = all.find((pkg) => pkg.id === shownId);

  function toggle(id: string) {
    setShownId(id);
    setPicked(
      pickedIds.includes(id)
        ? pickedIds.filter((other) => other !== id)
        : [...pickedIds, id],
    );
  }

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <h2 className="text-3xl font-extrabold tracking-tight">
          Pick only what you need
        </h2>
        <div className="flex flex-wrap items-center gap-1.5 text-sm font-semibold">
          {PRESET_IDS.map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={preset === id}
              onClick={() => setPicked(PRESETS[id])}
              className="rounded-full bg-tone px-3 py-1 aria-pressed:bg-primary aria-pressed:text-primary-foreground"
            >
              {id}
            </button>
          ))}
        </div>
      </div>
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="flex flex-col gap-3 rounded-block bg-panel p-4">
          {areas.map((area) => (
            <AreaLine
              key={area.id}
              area={area}
              pickedIds={pickedIds}
              onToggle={toggle}
            />
          ))}
        </div>
        {shown ? (
          <PackageCard pkg={shown} example={examples[shown.id]} />
        ) : null}
      </div>
      <div className="flex items-center gap-2 rounded-block bg-hue py-2 pr-2 pl-4 text-white">
        <code className="min-w-0 flex-1 overflow-x-auto py-1 text-sm whitespace-nowrap [scrollbar-width:none]">
          {command}
        </code>
        <CopyButton
          text={command}
          className="size-8 bg-white/15 hover:bg-white/25"
        />
      </div>
    </section>
  );
}

/** One area as a coloured line, with a stop for each package. */
function AreaLine({
  area,
  pickedIds,
  onToggle,
}: {
  area: PickerArea;
  pickedIds: string[];
  onToggle: (id: string) => void;
}) {
  return (
    <div
      data-area={area.id}
      className="grid gap-x-3 gap-y-2 md:grid-cols-[8.5rem_minmax(0,1fr)]"
    >
      <h3 className="md:pt-1.5">
        <span className="inline-block rounded-md bg-(--line) px-2 py-0.5 text-[13px] font-bold text-white">
          {area.name}
        </span>
      </h3>
      <div className="grid grid-cols-4 gap-y-2 sm:grid-cols-6 md:grid-cols-10">
        {area.packages.map((pkg) => (
          <button
            key={pkg.id}
            type="button"
            title={pkg.text}
            aria-pressed={pickedIds.includes(pkg.id)}
            onClick={() => onToggle(pkg.id)}
            className="stop flex min-w-0 flex-col items-center gap-1 rounded-lg text-xs font-medium"
          >
            <span className="stop-dot grid size-9 place-items-center rounded-full">
              <PackageIcon id={pkg.id} size={16} />
            </span>
            {pkg.id}
          </button>
        ))}
      </div>
    </div>
  );
}

function PackageCard({
  pkg,
  example,
}: {
  pkg: PickerPackage;
  example?: ReactNode;
}) {
  return (
    <aside
      aria-label={pkg.id}
      className="flex min-w-0 flex-col gap-3 rounded-block bg-tone p-4"
    >
      <div>
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="text-xl font-extrabold tracking-tight">{pkg.id}</h3>
          <Link
            href={pkg.href}
            className="text-sm font-semibold text-link underline underline-offset-4"
          >
            Open docs
          </Link>
        </div>
        <p className="mt-1 text-sm leading-snug">{pkg.text}.</p>
        {pkg.uses.length > 0 ? (
          <p className="mt-1 text-[13px] text-soft">
            Uses {pkg.uses.join(", ")}
          </p>
        ) : null}
      </div>
      <div key={pkg.id} className="flex min-h-56 flex-1 flex-col">
        {example ?? (
          <CommandLine command={`bun add ${pkg.installs.join(" ")}`} />
        )}
      </div>
    </aside>
  );
}
