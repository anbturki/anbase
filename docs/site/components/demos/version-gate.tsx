"use client";
import { Badge, Slider } from "@anbase/components";
import { checkVersion } from "@anbase/version-gate";
import { useState } from "react";

type Result = ReturnType<typeof checkVersion>;
function verdict(result: Result) {
  if (result.belowMinimum)
    return { tone: "destructive", label: "Blocked" } as const;
  if (result.belowRecommended)
    return { tone: "warning", label: "Update soon" } as const;
  return { tone: "success", label: "Current" } as const;
}
export function VersionDemo() {
  const [n, setN] = useState([4]);
  const v = `1.${n[0]}.0`;
  const r = checkVersion(v, {
    minimumVersion: "1.3.0",
    recommendedVersion: "1.6.0",
  });
  const { tone, label } = verdict(r);
  return (
    <div className="flex w-full max-w-60 flex-col gap-3">
      <div className="flex items-center justify-between text-sm">
        <span className="font-mono">{v}</span>
        <Badge variant="secondary" tone={tone}>
          {label}
        </Badge>
      </div>
      <Slider
        value={n}
        onValueChange={setN}
        max={9}
        thumbLabels="Client version"
      />
    </div>
  );
}
