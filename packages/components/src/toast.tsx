"use client";

import {
  CircleCheck,
  Info,
  Loader2,
  OctagonX,
  TriangleAlert,
} from "lucide-react";
import { type CSSProperties, useContext } from "react";
import { Toaster as SonnerToaster, type ToasterProps } from "sonner";
import { ThemePortContext } from "./theme/theme-port";

export { type ExternalToast, toast } from "sonner";
export type { ToasterProps };

const TOASTER_STYLE = {
  "--normal-bg": "var(--popover)",
  "--normal-text": "var(--popover-foreground)",
  "--normal-border": "var(--border)",
  "--border-radius": "var(--radius)",
} as CSSProperties;

// The port, not a theme library's hook; without a ThemeProvider sonner
// follows the OS preference.
export function Toaster(props: ToasterProps) {
  const theme = useContext(ThemePortContext)?.theme ?? "system";

  return (
    <SonnerToaster
      theme={theme}
      className="toaster group"
      icons={{
        success: <CircleCheck className="size-4" />,
        info: <Info className="size-4" />,
        warning: <TriangleAlert className="size-4" />,
        error: <OctagonX className="size-4" />,
        loading: <Loader2 className="size-4 animate-spin" />,
      }}
      style={TOASTER_STYLE}
      {...props}
    />
  );
}
