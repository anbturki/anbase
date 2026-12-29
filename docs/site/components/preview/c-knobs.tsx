"use client";
import {
  Label,
  Slider,
  ToggleGroup,
  ToggleGroupItem,
} from "@anbase/components";
import { type CSSProperties, type ReactNode, useState } from "react";
import { CopyBtn } from "./code-tabs";
import {
  ButtonsDemo,
  ControlsDemo,
  DurableDemo,
  FormDemo,
  OtpDemo,
  TableDemo,
  TabsDemo,
} from "./demos";

const HUES = [
  ["Emerald", "#0b7a53"],
  ["Tangerine", "#c2410c"],
  ["Plum", "#8e2a7f"],
  ["Cobalt", "#2547d0"],
  ["Ink", "#26313b"],
] as const;
const DENSITIES = ["compact", "normal", "comfortable"] as const;
export function Knobs({ children }: { children: ReactNode }) {
  const [hue, setHue] = useState<string>(HUES[0][1]);
  const [r, setR] = useState([10]);
  const [d, setD] = useState<string>("compact");
  const [sh, setSh] = useState([0]);
  const css = `:root {\n  --primary: ${hue};\n  --radius: ${((r[0] ?? 0) / 16).toFixed(3)}rem;\n  --shadow-strength: ${sh[0]};\n}`;
  return (
    <div
      className="c-page"
      style={
        {
          "--primary": hue,
          "--hue": hue,
          "--radius": `${(r[0] ?? 0) / 16}rem`,
          "--shadow-strength": sh[0],
        } as CSSProperties
      }
      data-density={d}
    >
      <div className="c-hero">
        <div className="c-left" data-density="compact">
          <h1>Change one token. Every component follows.</h1>
          <p>
            anbase is 38 open source TypeScript packages, and a CLI that wires
            them into your app.
          </p>
          <div className="c-knobs">
            <Label>Colour</Label>
            <div className="c-hues">
              {HUES.map(([n, v]) => (
                <button
                  type="button"
                  key={v}
                  aria-label={n}
                  aria-pressed={hue === v}
                  style={{ background: v }}
                  onClick={() => setHue(v)}
                />
              ))}
            </div>
            <Label>Radius</Label>
            <Slider
              value={r}
              onValueChange={setR}
              max={24}
              thumbLabels="Radius"
            />
            <Label>Shadow</Label>
            <Slider
              value={sh}
              onValueChange={setSh}
              max={3}
              step={0.5}
              thumbLabels="Shadow"
            />
            <Label>Density</Label>
            <ToggleGroup
              type="single"
              value={d}
              onValueChange={(v) => v && setD(v)}
              size="sm"
              className="justify-start"
            >
              {DENSITIES.map((x) => (
                <ToggleGroupItem key={x} value={x}>
                  {x}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
          <div className="c-css">
            <pre>{css}</pre>
            <CopyBtn text={css} className="c-copy" />
          </div>
        </div>
        <div className="c-scene">
          <div style={{ gridArea: "t" }}>
            <TableDemo />
          </div>
          <div style={{ gridArea: "f" }}>
            <FormDemo />
          </div>
          <div style={{ gridArea: "o" }}>
            <OtpDemo />
          </div>
          <div style={{ gridArea: "c" }}>
            <ControlsDemo />
          </div>
          <div style={{ gridArea: "d" }}>
            <DurableDemo />
          </div>
          <div style={{ gridArea: "b" }}>
            <ButtonsDemo />
          </div>
          <div style={{ gridArea: "s" }}>
            <TabsDemo />
          </div>
        </div>
      </div>
      {children}
    </div>
  );
}
