import type { DatabaseProvider } from "../constants";
import type { DatabaseAdapter } from "./database-port";
import { neonDatabase } from "./neon";
import { noDatabase } from "./none";

export type {
  DatabaseAdapter,
  DatabaseOrigin,
  DatabaseRoot,
} from "./database-port";

export const DATABASE_ADAPTERS: Readonly<
  Record<DatabaseProvider, DatabaseAdapter>
> = {
  neon: neonDatabase,
  none: noDatabase,
};
