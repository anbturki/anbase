import {
  DEFAULT_SEEDED_REMOVAL,
  EJECT_EXPORTS_MODES,
  EJECT_SOURCES,
  LINK_STRATEGIES,
  SEEDED_REMOVALS,
  WORKSPACE_MANAGERS,
} from "@anbase/scaffold";
import { BUMP_SCOPE_LABEL, PIN_FLAGS } from "../bumps";
import { colors } from "../colors";
import { DEFAULT_DETAIL_LEVEL, DETAIL_LEVELS } from "../commands/flags";
import {
  CLI_COMMAND,
  type CliCommand,
  COMPONENT_ACTION,
} from "../contract/commands";
import { PAGE_LIMITS } from "../contract/select";
import { cliLine, flagSpelling } from "../contract/spelling";
import {
  EJECT_DEFAULTS,
  RANGE_STYLES,
  UPSTREAM_DELIVERIES,
} from "../eject/constants";
import { PRESET_IDS } from "../presets";
import { REGISTRY_ITEM_IDS } from "../registry";
import {
  SHADCN_REGISTRY_DEFAULTS,
  SHADCN_REGISTRY_OUT_DIR,
} from "../registry/shadcn";
import { commandUsage, HELP_USAGE } from "./command-usage";

const PIN = flagSpelling(PIN_FLAGS.pin);
const UNPIN = flagSpelling(PIN_FLAGS.unpin);

/** Each command's usage line, in the order help lists them; each names exactly the command's flags. */
export const COMMAND_USAGE = {
  [CLI_COMMAND.init]: commandUsage(CLI_COMMAND.init),
  [CLI_COMMAND.setup]: commandUsage(CLI_COMMAND.setup),
  [CLI_COMMAND.add]: commandUsage(CLI_COMMAND.add),
  [CLI_COMMAND.remove]: commandUsage(CLI_COMMAND.remove),
  [CLI_COMMAND.upgrade]: commandUsage(CLI_COMMAND.upgrade),
  [CLI_COMMAND.ownership]: commandUsage(CLI_COMMAND.ownership),
  [CLI_COMMAND.component]: commandUsage(CLI_COMMAND.component),
  [CLI_COMMAND.generate]: commandUsage(CLI_COMMAND.generate),
  [CLI_COMMAND.eject]: commandUsage(CLI_COMMAND.eject),
  [CLI_COMMAND.upstream]: commandUsage(CLI_COMMAND.upstream),
  [CLI_COMMAND.reattach]: commandUsage(CLI_COMMAND.reattach),
  [CLI_COMMAND.list]: commandUsage(CLI_COMMAND.list),
  [CLI_COMMAND.doctor]: commandUsage(CLI_COMMAND.doctor),
  [CLI_COMMAND.mcp]: commandUsage(CLI_COMMAND.mcp),
} as const satisfies Record<CliCommand, string>;

/** Built per call, so it takes the colour choice `main()` made. */
export function helpText(): string {
  return `${colors.bold("anbase")} - scaffold Bun monorepo projects from composable modules

Usage:
${Object.values(COMMAND_USAGE)
  .map((line) => `  ${line}`)
  .join("\n")}
  ${HELP_USAGE}

Components (copied source, not a module - ${cliLine(CLI_COMMAND.component, COMPONENT_ACTION.add, "<name...>")}):
  ${REGISTRY_ITEM_IDS.join(", ")}

Flags:
  --preset       ${PRESET_IDS.join(" | ")}
  --scope        npm scope, e.g. @myapp (init default: derived from app name; upgrade: migrate to it)
  --answer       set a module option, repeatable, e.g. --answer auth.methods=emailCode,emailLink
                 (\`${cliLine(CLI_COMMAND.list)}\` shows each module's options)
  --yes, -y      answer yes to confirmations; with --yes the CLI never prompts
  --json         print one JSON result on stdout, for success and errors
  --no-input     never prompt; a question with no default fails and names the flag that answers it
  --color        colour human output even when piped (as FORCE_COLOR does)
  --no-color     never colour human output, over every other setting (as NO_COLOR does)
  --detail       with --json: ${DETAIL_LEVELS.join(" | ")} (default ${DEFAULT_DETAIL_LEVEL}); full adds unchanged entries,
                 diffs and file bodies (add, upgrade, generate package, upstream, reattach)
  --fields       with --json, comma-separated: list keeps these module fields; doctor keeps these sections
  --limit        with --json: list returns this many modules per page (default ${PAGE_LIMITS.default}, max ${PAGE_LIMITS.max})
  --cursor       with --json: list resumes from the nextCursor a previous page returned
  --force        init: apply into a non-empty target dir; add: re-apply target module;
                 component registry: replace files in --out that have other content;
                 reattach: go ahead even when the release lacks local changes
  --apply        upgrade: write the results; ${CLI_COMMAND.ownership}: convert (default is a dry run)
  --dry-run      add, init: list the files, installs, commands and answers, write nothing;
                 remove: list the files it changes or keeps and the uninstalls, change nothing;
                 component add: list the components, files and installs, write nothing;
                 component registry: list the files it would write, write nothing;
                 generate package: list the files; eject: fetch and print the plan;
                 upstream: print the diff and the commands; reattach: run the check, change nothing
  --adopt        upgrade: replace a drifted file with the new render, repeatable
  --keep         upgrade: keep your side of a patched file's conflicts, repeatable;
                 <path>:<key> keeps one key, whatever anbase changes in it
  --take         upgrade: take anbase's side of a patched file's conflicts, repeatable;
                 <path>:<key> takes one key
  --assume-defaults
                 upgrade: allow --adopt of files whose module has no recorded answers
  --no-wiring    upgrade <module-id>: plan only the named modules' own files, not the
                 files of modules wired to them (observers, sibling-hook writes)
  --no-bump      add, upgrade: leave ${BUMP_SCOPE_LABEL} ranges below what generated code imports,
                 and ranges below a module's floor, as they are (the plan still lists them)
  ${PIN}          add, upgrade: keep this ${BUMP_SCOPE_LABEL} package at its own range, repeatable;
                 recorded in the manifest, so later add/upgrade/doctor honour it (never below a
                 module's floor)
  ${UNPIN}        add, upgrade: drop a recorded pin, repeatable
  --source       eject: ${EJECT_SOURCES.join(" | ")} (default ${EJECT_DEFAULTS.source})
  --repo         eject: the anbase git URL, or with --source local-checkout the path to a clone
                 (default ${EJECT_DEFAULTS.repo})
  --dir          eject: where the copy goes (default ${EJECT_DEFAULTS.dir})
  --exports      eject: ${EJECT_EXPORTS_MODES.join(" | ")} (default ${EJECT_DEFAULTS.exports})
  --link         eject: the root field that forces one copy, ${LINK_STRATEGIES.join(" | ")} (default ${EJECT_DEFAULTS.link})
  --manager      eject: ${WORKSPACE_MANAGERS.join(" | ")} (default ${EJECT_DEFAULTS.manager})
  --no-pin       eject: leave the package out of the manifest's pins
  --no-install   eject: skip the final install; component add: copy the files, install nothing
  --delivery     upstream: ${UPSTREAM_DELIVERIES.join(" | ")} (default ${EJECT_DEFAULTS.delivery})
  --upstream-repo, --push-repo
                 upstream: OWNER/REPO the pull request or issue opens on, and the branch is pushed to
  --base-branch, --branch, --title, --body
                 upstream: pull request base, and templates taking {{package}} {{name}} {{version}} {{ref}} {{patch}}
  --github-host  upstream: the GitHub host (default ${EJECT_DEFAULTS.githubHost}); another host is passed to gh as GH_HOST
  --patch-dir, --patch-file
                 upstream --delivery patch-file: where the patch goes (default ${EJECT_DEFAULTS.patchDir}/${EJECT_DEFAULTS.patchFile})
  --to           reattach: the version to depend on (default ${EJECT_DEFAULTS.reattachTo})
  --range        reattach: ${RANGE_STYLES.join(" | ")} (default ${EJECT_DEFAULTS.reattachRange})
  --fail-behind  doctor: fail when an ejected package is this far behind (default ${EJECT_DEFAULTS.failBehind})
  --cwd          run command against this directory (default: current); mcp: the default project
  --read-only    mcp: serve only the tools that change nothing
  --seeded       remove: ${SEEDED_REMOVALS.join(" | ")} the module's seeded files (default ${DEFAULT_SEEDED_REMOVAL}; without it, remove asks)
  --target-dir   component add: write root, in place of the default apps/client
  --no-manifest  component add: skip the .anbase/manifest.json requirement, for retrofitting into an existing non-scaffolded project
  --skip-format  component add: leave the copied files as the registry wrote them (no biome check --write)
  --dependency   init, add, component add: <name>@<range> in place of the range anbase installs for a
                 package the run installs, also over a range the project declares; repeatable
  --namespace    component registry: the components.json namespace its items point at (default ${SHADCN_REGISTRY_DEFAULTS.namespace})
  --name         component registry: the catalog's name (default ${SHADCN_REGISTRY_DEFAULTS.name})
  --homepage     component registry: the catalog's homepage (default ${SHADCN_REGISTRY_DEFAULTS.homepage})
  --url          component registry: where it is served, with {name} for the item; set, items list
                 namespaced registry dependencies (default: unset, none)
  --out          component registry: the directory it writes (default ${SHADCN_REGISTRY_OUT_DIR})
  --set          setup: a .env value to use without being asked, repeatable; a secret comes from an
                 environment variable of its name instead, never from this flag
  --skip-checks  setup: write the credentials without checking them with their provider
  --version      print version and exit
  --help         print this help and exit
`;
}
