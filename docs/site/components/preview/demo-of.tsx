import type { ReactNode } from "react";
import {
  ButtonsDemo,
  CacheDemo,
  ControlsDemo,
  DurableDemo,
  ErrorsDemo,
  FormDemo,
  RateLimitDemo,
  TableDemo,
  TabsDemo,
  VersionDemo,
} from "./demos";
export const PREVIEWS: Record<string, ReactNode> = {
  "rate-limit": <RateLimitDemo />,
  cache: <CacheDemo />,
  forms: <FormDemo />,
  table: <TableDemo />,
  components: <ControlsDemo />,
  ui: <ButtonsDemo />,
  durable: <DurableDemo />,
  errors: <ErrorsDemo />,
  "version-gate": <VersionDemo />,
  primitives: <TabsDemo />,
};
