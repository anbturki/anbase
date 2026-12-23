import { BACKEND_DIR } from "../paths";
import { WRANGLER_CONFIG_FILE } from "../workers/files";

/** The backend Worker's wrangler config, which db, storage and email bind into. */
export const WRANGLER_CONFIG = `${BACKEND_DIR}/${WRANGLER_CONFIG_FILE}`;
