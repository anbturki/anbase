"use client";
import {
  Label,
  Slider,
  ToggleGroup,
  ToggleGroupItem,
} from "@anbase/components";
import { useEffect, useState } from "react";
import { CopyButton } from "@/components/code/copy-button";

const HUES = [
  { name: "Emerald", value: "#0b7a53" },
  { name: "Tangerine", value: "#c2410c" },
  { name: "Plum", value: "#8e2a7f" },
  { name: "Cobalt", value: "#2547d0" },
  { name: "Ink", value: "#26313b" },
] as const;
export const DENSITIES = ["compact", "normal", "comfortable"] as const;
export type Density = (typeof DENSITIES)[number];
const REM = 16;

export type Theme = {
  hue: string;
  radius: number;
  shadow: number;
  density: Density;
};
export const START_THEME: Theme = {
  hue: HUES[0].value,
  radius: 10,
  shadow: 0,
  density: "compact",
};

const isDensity = (value: string): value is Density =>
  DENSITIES.some((density) => density === value);

export function ThemeStudio({
  theme,
  onChange,
}: {
  theme: Theme;
  onChange: (theme: Theme) => void;
}) {
  const [touched, setTouched] = useState(false);
  const radius = `${theme.radius / REM}rem`;
  const css = `:root {
  --primary: ${theme.hue};
  --radius: ${radius};
  --shadow-strength: ${theme.shadow};
}`;

  useEffect(() => {
    if (!touched) return;
    const { style } = document.documentElement;
    style.setProperty("--hue", theme.hue);
    style.setProperty("--radius", radius);
    style.setProperty("--shadow-strength", String(theme.shadow));
  }, [touched, theme, radius]);

  function change(part: Partial<Theme>) {
    setTouched(true);
    onChange({ ...theme, ...part });
  }

  return (
    <div className="flex flex-col gap-3" data-density="compact">
      <div className="grid grid-cols-[4rem_minmax(0,1fr)] items-center gap-x-3 gap-y-3.5 rounded-block bg-panel p-4">
        <Label>Colour</Label>
        <div className="flex gap-2.5">
          {HUES.map(({ name, value }) => (
            <button
              key={value}
              type="button"
              aria-label={name}
              aria-pressed={theme.hue === value}
              onClick={() => change({ hue: value })}
              style={{ background: value }}
              className="size-7 rounded-full aria-pressed:shadow-[0_0_0_2px_var(--panel),0_0_0_4.5px_var(--ink)]"
            />
          ))}
        </div>
        <Label>Radius</Label>
        <Slider
          value={[theme.radius]}
          onValueChange={([value = 0]) => change({ radius: value })}
          max={24}
          thumbLabels="Radius"
        />
        <Label>Shadow</Label>
        <Slider
          value={[theme.shadow]}
          onValueChange={([value = 0]) => change({ shadow: value })}
          max={3}
          step={0.5}
          thumbLabels="Shadow"
        />
        <Label>Density</Label>
        <ToggleGroup
          type="single"
          size="sm"
          className="justify-start"
          value={theme.density}
          onValueChange={(value) =>
            isDensity(value) && change({ density: value })
          }
          aria-label="Density"
        >
          {DENSITIES.map((density) => (
            <ToggleGroupItem key={density} value={density}>
              {density}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <div className="relative rounded-block bg-hue px-4 py-3.5 text-white">
        <pre className="overflow-x-auto font-mono text-[13px] leading-[1.6]">
          {css}
        </pre>
        <CopyButton
          text={css}
          className="absolute top-2.5 right-2.5 hover:bg-white/20"
        />
      </div>
    </div>
  );
}
