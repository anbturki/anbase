import { REGISTRY_DEPENDENCY_SPECS, spec } from "../dependency-specs";
import type { RegistryItem } from "../types";

const CONTENT = `"use client";

import {
  CircleCheck,
  Info,
  Loader2,
  OctagonX,
  TriangleAlert,
} from "lucide-react";
import { useTheme } from "next-themes";
import type { CSSProperties } from "react";
import { Toaster as SonnerToaster, type ToasterProps } from "sonner";

export function Toaster({ ...props }: ToasterProps) {
  const { theme = "system" } = useTheme();

  return (
    <SonnerToaster
      theme={theme as ToasterProps["theme"]}
      className="toaster group"
      icons={{
        success: <CircleCheck className="size-4" />,
        info: <Info className="size-4" />,
        warning: <TriangleAlert className="size-4" />,
        error: <OctagonX className="size-4" />,
        loading: <Loader2 className="size-4 animate-spin" />,
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius)",
        } as CSSProperties
      }
      {...props}
    />
  );
}
`;

const sonnerItem: RegistryItem = {
  id: "sonner",
  name: "Toaster (sonner)",
  description:
    "Toast notifications on the sonner library, themed off @anbase/ui's popover/border tokens and next-themes' resolved theme.",
  dependencies: [
    spec(REGISTRY_DEPENDENCY_SPECS.sonner),
    spec(REGISTRY_DEPENDENCY_SPECS.nextThemes),
  ],
  files: [{ target: "src/components/ui/sonner.tsx", content: CONTENT }],
};

export default sonnerItem;
