import type { ReactNode } from "react";
import { CacheDemo } from "./cache";
import { ButtonsDemo, ControlsDemo, TabsDemo } from "./components";
import { DurableDemo } from "./durable";
import { ErrorsDemo } from "./errors";
import { FormDemo } from "./forms";
import { RateLimitDemo } from "./rate-limit";
import { TableDemo } from "./table";
import { VersionDemo } from "./version-gate";

/** Live previews, by package. Each runs the published package in the browser. */
export const PREVIEWS: Record<string, ReactNode> = {
  cache: <CacheDemo />,
  components: <ControlsDemo />,
  durable: <DurableDemo />,
  errors: <ErrorsDemo />,
  forms: <FormDemo />,
  primitives: <TabsDemo />,
  "rate-limit": <RateLimitDemo />,
  table: <TableDemo />,
  ui: <ButtonsDemo />,
  "version-gate": <VersionDemo />,
};
