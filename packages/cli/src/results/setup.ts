import type { CliNextStep } from "../contract/cli-error";
import type { GroupResult } from "../setup/values";

export const DATABASE_STATUSES = ["ready", "left-alone"] as const;
export type DatabaseStatus = (typeof DATABASE_STATUSES)[number];
export const DATABASE_STATUS = {
  ready: "ready",
  leftAlone: "left-alone",
} as const satisfies Record<string, DatabaseStatus>;

export type SetupAddress = { name: string; url: string };

/** What `setup` did. It names variables, never their values. */
export type SetupData = {
  app: string;
  env?: {
    path: string;
    created: boolean;
    /** Names .env.example lists and .env did not. */
    added: readonly string[];
    /** Names given a value in this run. */
    filled: readonly string[];
  };
  optional: readonly GroupResult[];
  database?: DatabaseStatus;
  warnings: readonly string[];
  addresses: readonly SetupAddress[];
  next: readonly CliNextStep[];
};
