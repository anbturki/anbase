import { MODULE_CHANGE_KIND, type ModuleChange } from "@anbase/scaffold";
import {
  EMAIL_EXTENSION_DEFAULTS,
  EMAIL_EXTENSION_SINCE,
  EMAIL_PATH,
  emailExtensionPath,
} from "./extension-file";

const SEED_PATH = emailExtensionPath({
  file: EMAIL_EXTENSION_DEFAULTS.extensionFile,
  exported: EMAIL_EXTENSION_DEFAULTS.extensionExport,
});
const SEED_EXPORT = EMAIL_EXTENSION_DEFAULTS.extensionExport;

export const EMAIL_CHANGES: readonly ModuleChange[] = [
  {
    kind: MODULE_CHANGE_KIND.note,
    version: EMAIL_EXTENSION_SINCE,
    summary: `${EMAIL_PATH} reads hooks, overrides, plugins and project adapters from a project-owned ${SEED_PATH}`,
    steps: [
      `Optional: to add hooks or your own adapters without editing ${EMAIL_PATH}, create ${SEED_PATH} exporting ${SEED_EXPORT}: EmailProjectExtension (from @anbase/email) with hooks, overrides, plugins and adapters`,
      `Then pass it on: createEmailPort(config, logger, ${SEED_EXPORT}), and pick a project adapter with projectEmailAdapter(${SEED_EXPORT}.adapters, EMAIL_PROVIDER) before parsing the built-in providers`,
      "Raise @anbase/email to the release with extendEmailPort; @anbase/extend installs with it as a peer",
    ],
  },
];
