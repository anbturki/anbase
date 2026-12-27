---
name: anbase-cli
description: 'Use `@anbase/cli` (bin `anbase`) to create a new Bun monorepo project or wire an existing one from composable modules that consume @anbase/* packages - `anbase init` with the `empty`, `api`, `web` or `full` preset, `anbase add`/`remove` for single modules with dependency closure and conflict checks, `anbase list`/`doctor`, `anbase eject`/`upstream`/`reattach` to take an @anbase/* package''s source into the project, send the change back and return to the release, `anbase component add <name>` for shadcn-style copied-source components with a heavy third-party dependency (toast, drawer, OTP input, command palette, calendar, resizable panels, carousel, chart, phone input, combobox/multi-select) or a required sibling module (the six auth screens - sign-in/sign-up/magic-link/OTP-request/OTP-verify/OAuth-provider-row - each `requiresModules: ["auth"]`), the same items as a shadcn-format registry for `shadcn add`. Trigger phrases - "scaffold a new project", "create an app on anbase", "anbase init", "add a module", "set up anbase in this project" (the anbase built-in module automates the consumer wiring), "eject an anbase package", "we cannot wait for an anbase release", "upstream our change to anbase", "reattach", "write a third-party anbase module", "anbase.config.ts", "anbase-module keyword", "add a toast/drawer/OTP/command/calendar/carousel/chart/phone-input/combobox component", "add a sign-in/sign-up/magic-link/OAuth screen". Project creation and anbase consumer wiring should go through this CLI, never be re-typed by hand.'
---

# @anbase/cli

The `anbase` binary: scaffolds Bun monorepo projects from composable modules
and retrofits modules into existing ones. Generated projects consume
`@anbase/*` packages (env, errors, elysia, logger, db, next, ui, components,
query, forms) instead of template copies of them. Built on `@anbase/scaffold` (see `anbase-scaffold` for the
Module/Ctx/runner SDK). Idempotent by manifest: every applied module is
recorded in `.anbase/manifest.json` with its version and answers.

A project is in one of two ownership modes, recorded in the manifest:

| Mode | Who | What anbase keeps | `anbase upgrade` |
|---|---|---|---|
| `create-once` | every project `anbase init` creates | modules, versions, answers, pins, scope: no per-file record, no `.anbase/base` | records module versions, raises `@anbase/*` ranges, lists the changes to make by hand (see "Upgrading a create-once project") |
| `managed` | projects created before create-once (a manifest with no `ownership` field) | also every file a module wrote, as `owned`, `patched` or `seeded`, and each owned file as generated under `.anbase/base/<path>` (commit it like a lockfile) | merges template changes into the files (see "Upgrading a managed project") |

In a create-once project the CLI creates the project and adds modules;
after that every generated file is the project's to edit, and fixes arrive
through `@anbase/*` package updates. A managed project keeps working as
before with this CLI; `anbase ownership create-once` converts it (see
"Converting a managed project").

See the `anbase` skill for how to install it and how to propose changes.

## Commands

Create a project with `bunx @anbase/cli init <app-name>`. Inside a project,
install the CLI as a pinned root devDependency and run it from there:

```sh
bun add -d --exact @anbase/cli@<version>   # once; commits package.json + bun.lock
bun install                                # every CI run
bunx anbase doctor                         # or: bun run anbase doctor
```

The pin puts the CLI version in the lockfile, so CI, every machine and every
agent render with the same module versions; `bunx @anbase/cli` without a
version runs whatever is newest that day. `bunx anbase` with the
devDependency installed runs the local binary and never touches a registry.

Inside a clone of the anbase repository, run it as `bun run cli -- <command>` (or
`bun packages/cli/src/index.ts <command>`).

- `anbase init [app-name] [--preset <id>] [--scope <scope>] [--answer
  <module>.<key>=<value>]... [--dependency <name@range>]... [--yes] [--force]
  [--dry-run] [--cwd <path>]` - wizard or
  flag-driven scaffold into `<cwd>/<app-name>`. `--dry-run` lists every
  file (`create`/`update`/`delete`, seeded marked), every `bun add`, every
  other command and the answers recorded, and writes nothing, not even the
  target directory. The app name is an npm package name valid for new
  packages: lowercase letters, digits, `-`, `_` and `.`, starting with a
  letter or digit (optionally `@scope/` first, same rule); `~app`, `-app`,
  `.app` and `_app` exit 2 with `INVALID_FLAG_VALUE` before anything is
  written.
  Resumes a failed run: already-applied modules are skipped when re-run with
  `--force` on the same dir. In a managed project the failed run already
  stored the merge base (`.anbase/base`) of every file the modules before
  the failure wrote, so a later `anbase upgrade` does not report them as
  `drift`; a project whose init failed under an earlier CLI still lacks
  them: pass `--adopt <path>` once for each. `--dependency` installs a
  package at your range instead of anbase's (see "Choosing a package's
  range: `--dependency`").
- `anbase setup [--set <NAME>=<value>]... [--skip-checks] [--yes] [--cwd <path>]` -
  readies a scaffolded project for its first run; the generated root script
  `bun run setup` calls it. See "Setting a project up".
- `anbase add <module-id|package> [--answer <module>.<key>=<value>]... [--yes]
  [--force] [--dry-run] [--no-bump] [--pin <package>]... [--unpin <package>]...
  [--dependency <name@range>]... [--cwd <path>]` - with a package name instead of a module id, reviews and
  registers an installed third-party module first (see "Third-party
  modules"); then applies the
  module plus its not-yet-applied transitive `requires`; `noop` exit 0 when
  the manifest already records the module, at any version (an older one
  prints ``Run `anbase upgrade <id> --apply` to update it``: `add` never
  re-renders an applied module); bidirectional conflict
  check against applied modules; `--force` re-applies the target using its
  recorded answers, with any `--answer` merged over them: a passed key
  replaces only that key, every other recorded answer stays (the same merge
  `anbase upgrade --answer` does). A manifest too old to record answers
  counts as the declared defaults, and an answer the module added after
  the recorded version gets the value that version rendered with (see
  "Answers a module added later"). The plan lists applied `requires` the running CLI renders
  at a newer version under `Behind this CLI, left as they are`: `add` does
  not touch them or their recorded versions, and `anbase upgrade --apply`
  updates them. `--answer` only takes modules this run applies (the newcomers,
  or the target with `--force`). `add` also raises `@anbase/*` ranges the
  new code needs (see "Dependency versions" below); `--no-bump` lists them
  as a warning and leaves them. A failure partway through a `requires` chain is atomic
  only for the module named on the command line - any prerequisite already
  applied stays applied and in the manifest. Both `add` and `init` print
  `Applied: <ids>.` ahead of the failure when that happened, so the message
  never implies the tree is unchanged when it isn't.
- `anbase add <module> --dry-run` - prints the plan, then every file the
  add would `create`, `update` or `delete` (the labels `ng generate
  --dry-run` and `nx g --dry-run` use; seeded files are marked), the `bun
  add` calls (`Installs`), any other command (`Commands`, e.g. the biome
  pass) and every answer the manifest would record, and writes nothing: no
  file, no manifest, no install, no `anbase.config.ts` registration for a
  third-party package (it says `Registers <package> in anbase.config.ts`
  instead). It runs the modules against a temporary copy of the project, so
  checks and refusals behave exactly as in a real `add`. Also prints the
  range bumps of the normal plan. Not listed: the `package.json` edits a
  `bun add` makes (they are the `Installs` lines), and files a command
  would generate (create-next-app's app, a drizzle-kit migration).

  ```text
  $ anbase add cache --dry-run
  Files (3):
    create  apps/backend/src/lib/cache.ts (cache)
    update  .env.example (cache)
    update  compose.yaml (cache, compose)
  Installs (1):
    apps/backend: bun add @anbase/cache@^0.3.1 @anbase/env@^0.4.1 zod@^4.6.5
  Commands (1):
    .: bunx @biomejs/biome check --write .
  Answers recorded:
    cache: (none)
  Dry run: nothing written. Re-run without --dry-run to apply.
  ```
- `anbase ownership create-once [--apply] [--cwd <path>]` - converts a
  managed project to create-once; a dry run by default. See "Converting a
  managed project".
- `anbase remove <module-id> [--yes] [--dry-run] [--seeded keep|delete] [--cwd <path>]` - reverts one module;
  refuses when applied dependents require it, when the definition isn't
  loadable, or when the module has no `revert()`. Confirm defaults to No.
  The module's seeded files hold your own code, so they are kept (as plain,
  untracked files) unless you answer Yes to a second prompt, which defaults
  to No; `--yes` confirms the removal and keeps them. A file you already had
  at a seeded path before the module ran is listed as yours and never
  deleted. In a create-once project anbase records no files, so it finds
  the module's seeded paths by rendering the manifest and always keeps
  them (no second prompt); if that render fails, `remove` exits 1 with
  `Could not find <id>'s seeded files, so removing it could delete your
  code: <reason>` and changes nothing. Every other file the module's
  `revert()` deletes goes, edits included: commit first. A revert that fails partway puts the seeded files back.
  `--dry-run` reverts the module in a scratch copy and lists each file it
  would delete or update, each seeded file it keeps and each `bun remove`,
  leaving the project untouched. `--seeded keep|delete` answers the
  seeded-files question, so `anbase remove <id> --yes --seeded delete`
  deletes them unattended; without `--seeded` the prompt still asks
  (default No) and `--yes` keeps them. Any other value exits 2.
- Before `add` or `remove` writes anything, every module whose apply or
  sibling hooks the command would run, and that can check its render
  (`turborepo`, `terraform`, `github-actions`, and any third-party module
  declaring `checkRender`, see "Third-party modules"), renders against the
  manifest as each step of the command would leave it: one step per module
  applied (in the order the run applies them, so a state reached only
  partway through a multi-module add is checked too) or removed. The same
  pass checks the recorded answers of the module each step applies, of
  every applied module observing it, and of every module either of those
  observes, since their hooks read those answers whether or not they
  declare a check: with `backend-workers` and `storage` applied and a
  hand-edited `storage.r2Binding` of `"not valid"`, `anbase add db` exits 1
  naming `storage.r2Binding` before db writes anything. An answer whose
  rule reads other modules' answers (`backend.healthPath` against
  `auth.publishedPrefix`) is checked again at every step, against that
  step's manifest. A
  failure exits 1 with the
  project and manifest untouched, naming the answer to change: `anbase add
  backend-workers --force --answer backend-workers.environments=stg`, while
  `github-actions.deployEnvironments` records `stg,prd`, prints
  `github-actions: deployEnvironments lists prd, which is not one of
  backend-workers.environments (stg)` and `Nothing was applied.`; `anbase
  remove turborepo`, while `github-actions.checks` lists `typecheck`,
  prints the refusal, then `Change the github-actions answer the error
  names (anbase upgrade github-actions --answer
  github-actions.<key>=<value> --apply), or remove github-actions first
  (anbase remove github-actions), then re-run. Nothing was changed.` A
  bad recorded answer of the removed module or one it reads prints `Fix
  the recorded answer, then re-run. Nothing was changed.` A hook that still fails partway (a
  third-party observer with no check) names how to redo its wiring: `anbase
  add <observer> --force`, with `--answer <observer>.<key>=<value>` when it
  refused an answer.
- `anbase list [module-id...] [--fields <field,...>] [--limit <n>] [--cursor <cursor>] [--cwd <path>]` - presets and modules, with each module's `--answer`
  options. With `--cwd` it also loads the third-party modules registered in
  that project's `anbase.config.ts`, and lists installed `anbase-module`
  packages that are not registered, by name and version only (they are not
  imported).
- `--answer <module>.<key>=<value>` (repeatable) sets a module option. Each
  module declares what it takes in `answerSpecs` (`ANSWER_KINDS`: `boolean`,
  one `choice` or comma-separated `choices` from a closed set, `integer`
  with a `min`/`max`, `text` matched against a pattern with a human `format`
  hint; `anbase list` prints the range or format); an unknown module, key or
  value - or a module this command is not applying, which would silently
  ignore it - fails before anything is written. Today: `auth.methods`,
  `backend.extensionFile`, `backend.extensionExport`, `backend.healthPath`,
  `backend.logSkipPaths` (see "Health route" below),
  `shared.extensionFile`, `shared.extensionExport`, `db.extensionFile` (see
  "Extension points" below),
  `auth.publishedPrefix`, `auth.organizations`, `auth.roles`,
  `auth.rolePermissionSets`, `auth.rolePermissions`, `auth.creatorRole`, `auth.invitations`,
  `auth.invitationExpiresInSeconds`, `auth.membershipLimit`,
  `auth.organizationLimit`, `auth.organizationNameMaxLength`,
  `auth.organizationNounAr`, `auth.personalOrgOnSignUp`,
  `auth.personalOrgProtection`, `auth.apiKeys`,
  `auth.apiKeyPrefix`, `auth.apiKeyScopes`, `auth.apiKeyDefaultScopes`,
  `auth.apiKeyOrgScoped`, `auth.apiKeyOrgBinding`, `auth.apiKeyMaxExpiryDays`,
  `auth.apiKeyLastUsedThrottleSeconds` (see the `anbase-auth` skill's
  "Applying and changing organizations and API keys"), `auth.tokenStorage`,
  `auth.otpStorage`, `auth.rateLimit`, `auth.rateLimitStorage`,
  `auth.rateLimitWindowSeconds`, `auth.rateLimitMax`, `auth.rateLimitRules`,
  `auth.rateLimitScaleEnv`, `auth.rateLimitScaleMax`,
  `auth.ipAddressHeaders`, `auth.trustedProxies`, `auth.secureCookies`,
  `auth.cookieSameSite` (see the `anbase-auth` skill's "Token storage, rate
  limits and cookies in the auth module"), `auth.emailDelivery`,
  `auth.emailLinkMode`, `auth.emailExpiresInSeconds`,
  `auth.emailCodeInSubject`, `auth.emailDarkMode`, `auth.emailTextLink`, `auth.emailTextCode`, `auth.emailLocale`, `auth.codeLength`,
  `auth.signInEmailLimit`, `auth.signInEmailWindowSeconds`,
  `auth.emailRevokeSibling`, `auth.backgroundTasks` (see the `anbase-auth` skill's "Sign-in emails:
  a code and a link in one message, and links a scanner cannot spend"),
  `auth.modelNames`, `auth.fieldNames`, `auth.tableNamePrefix`,
  `auth.additionalFields`, `auth.mcpOAuth`, `auth.mcpResourcePath`,
  `auth.mcpScopes`, `auth.mcpRefreshTokens`, `auth.mcpAccessTokenSeconds`,
  `auth.mcpRefreshTokenDays`, `auth.mcpRefreshReuseSeconds`,
  `auth.mcpClientRegistration`, `auth.mcpClientManagement`, `auth.mcpRegistrationMax`,
  `auth.mcpRegistrationWindowSeconds`, `auth.mcpRedirectOrigins`,
  `auth.mcpSignInPath`, `auth.mcpCorsOrigins`, `auth.mcpCorsEndpoints`,
  `auth.mcpCorsHeaders`, `auth.mcpCorsMaxAgeSeconds`,
  `auth.mcpClientMetadataDocuments` (see the `anbase-auth` skill's "Letting MCP clients
  sign in with OAuth"; the naming answers: see the `anbase-auth` skill's
  "Naming the auth tables and columns"), `auth.signUp`, `auth.admin`,
  `auth.extensionFile`, `auth.extensionExport`, `auth.clientExtensionFile`,
  `auth.clientExtensionExport`, `auth.sentLinkTransport` (see the
  `anbase-auth` skill's "Who may sign up, admins, and your own auth code"),
  `auth.passkey`, `auth.passkeyRpName`, `auth.passkeyUserVerification`,
  `auth.passkeyAttachment`, `auth.passkeyRequireVerifiedEmail` (see the
  `anbase-auth` skill's "Passkey sign-in"),
  `anbase.*` (see "Agent files" below), `base.portBlock`,
  `base.<slot>Port` (`apiPreviewPort` included), `base.bindAddress`,
  `client.sameOriginApiProxy`, `client.startScript` (see "Client start
  script" below), `cloudflare-workers.*` and
  `backend-workers.*` (see "Workers answers" below),
  `db.acknowledgeExistingDb`, `db.user`, `db.password`, `db.database`,
  `db.hyperdriveBinding`, `db.hyperdriveIds`, `db.noticeLogLevel`, `db.appRole`,
  `db.appRoleAccess`, `db.appRoleSchema`, `db.revokePublicCreate`,
  `db.appRoleLedgerRead`, `db.appRolePasswordEnv`, `db.appRolePassword`, `db.migrationUrlEnv`
  (see "Least-privilege app role" below), `db.appendOnlyTables`,
  `db.appendOnlyAllow` (see "Append-only tables" below), `storage.r2Binding`,
  `storage.r2Buckets`, `storage.r2Jurisdiction`, `storage.checkAtStartup`,
  `storage.directUploads` (see "Direct uploads" below),
  `email.sendEmailBinding`, `email.allowedSenderAddresses`,
  `email.allowedDestinationAddresses`, `email.sendEmailRemote`,
  `email.extensionFile`, `email.extensionExport` (see "Email"
  below), `turborepo.envMode`,
  `turborepo.globalEnv`, `turborepo.globalPassThroughEnv`, `turborepo.env`,
  `turborepo.passThroughEnv`, `turborepo.taskEnv`,
  `turborepo.envInputs`, `turborepo.envInputTasks` (see "Turborepo task
  env" below), `audit.*` (see "Audit log" below), `terraform.*` (see
  "Terraform" below), `github-actions.*` (see "GitHub Actions" below),
  `posthog.*` (see "PostHog" below), `rate-limit.*` (see "Rate limiting"
  below), `mcp.*` (see the `anbase-mcp` skill's "The mcp CLI module"),
  `openapi.*` (see the `anbase-openapi` skill), `dev-mcp.*` (see the
  `anbase-dev-mcp` skill).
  Answers are recorded in the manifest, so
  `add --force` re-applies with them. Every module `init`/`add` applies gets
  an answers entry, `{}` included, with any static `default` its
  `answerSpecs` declare filled in under the passed values
  (`withDefaultAnswers`), so the manifest records what the module rendered
  with. A spec's optional `default` is typed by its kind. Every static
  answer declares one (`anbase.*` but `mcpConfig`, `auth.methods`,
  `auth.organizations`/`roles`/`rolePermissionSets`/`rolePermissions`/`invitations`/`invitationExpiresInSeconds`/`membershipLimit`/`organizationLimit`/`organizationNameMaxLength`/`personalOrgOnSignUp`/`personalOrgProtection`/`apiKeys`/`apiKeyScopes`/`apiKeyDefaultScopes`/`apiKeyOrgBinding`/`apiKeyMaxExpiryDays`/`apiKeyLastUsedThrottleSeconds`,
  `auth.tokenStorage`/`rateLimit`/`rateLimitStorage`/`rateLimitWindowSeconds`/`rateLimitMax`/`rateLimitRules`/`rateLimitScaleEnv`/`rateLimitScaleMax`/`ipAddressHeaders`/`trustedProxies`/`secureCookies`/`cookieSameSite`/`modelNames`/`fieldNames`/`tableNamePrefix`/`additionalFields`/`codeLength`/`signInEmailLimit`/`signInEmailWindowSeconds`/`backgroundTasks`,
  `auth.mcp*` (every MCP OAuth answer),
  `auth.signUp`/`admin`/`extensionFile`/`extensionExport`/`clientExtensionFile`/`clientExtensionExport`,
  `auth.passkey`/`passkeyRpName`/`passkeyUserVerification`/`passkeyAttachment`/`passkeyRequireVerifiedEmail`,
  `backend.*`,
  `shared.*`,
  `auth.publishedPrefix`, `base.bindAddress`, `client.sameOriginApiProxy`, `client.startScript`,
  `cloudflare-workers.deployScripts`/`images`/`workerTypesPath`/`environments`/`topLevelRelease`/`observability`/`observabilitySampling`/`services`/`apiBinding`,
  `backend-workers.environments`/`workersDev`/`previewUrls`/`topLevelRelease`/`deployScripts`/`buildOutdir`/`buildOutdirPerEnvironment`/`observability`/`observabilitySampling`/`services`/`workflows`/`workflowSchedules`/`workflowJobsFile`/`workerTypesPath`/`durableObjects`/`durableObjectStorage`/`durableObjectRoutes`/`durableObjectRouteAuth`/`durableObjectHibernation`/`durableObjectNameMaxLength`/`durableObjectRouteScopes`/`durableObjectsDir`/`containers`/`containerImages`/`containerBuildContexts`/`containerInstanceTypes`/`containerMaxInstances`/`containerSleepAfter`/`containerInternet`/`containerAllowedHosts`/`containerReportHost`/`containerDoneEvent`/`containerEnvPrefix`/`containersDir`,
  `db.*`, `storage.*`, `email.*`, `turborepo.*`, `audit.*` but `authSurface`, `terraform.*`, `github-actions.*`, `posthog.*`, `rate-limit.*`, `mcp.*` but `path`, `openapi.*`, `dev-mcp.*`); derived answers (`base.portBlock`,
  `base.<slot>Port`, each target's `workerName` and `compatibilityDate`,
  and `cloudflare-workers.workersDev`/`previewUrls`, which stay unset for
  wrangler to decide; `auth.creatorRole`, which is the first of `auth.roles`;
  `auth.apiKeyPrefix`, which follows the app name; `auth.apiKeyOrgScoped`,
  which follows `auth.organizations`; `auth.otpStorage`, which follows
  `auth.tokenStorage`; `auth.sentLinkTransport`, which follows whether
  `cloudflare-workers` is applied; `auth.emailRevokeSibling`, which is `all`
  when `auth.emailLinkMode=confirm` and `client.sameOriginApiProxy` put a
  Continue page in front of emailed links, else `code`; `audit.authSurface`, which is the first of
  `audit.surfaces`; `mcp.path`, which is `auth.mcpResourcePath` with
  `mcp.auth=mcp-token` or `mcp-auth`, else `/mcp`; `anbase.mcpConfig`, which is the opposite of
  `anbase.claudePlugin`; `backend-workers.durableWorkflow`, which follows the
  first `workflows` binding) declare and record none, so a later `portBlock` still
  moves every slot (`tests/answer-defaults.test.ts`).
- Every command accepts exactly the flags its usage line (`anbase --help`)
  names, plus the global `--json`, `--no-input`, `--color`, `--no-color`,
  `--help`/`-h` and
  `--version`/`-v`. Its flags are checked before anything runs, and the run
  exits 2 instead of running on (see "Strict flags" below for the codes):
  - a flag outside its list (`--dryrun`, or another command's flag such as
    `upgrade --yes`), quoted as typed, with every accepted flag listed and
    a suggestion when one is close:
    `error add does not accept --dryrun. Accepted flags: --answer, --yes, --force, --dry-run, --no-bump, --pin, --unpin, --dependency, --detail, --cwd. Run anbase add --help for usage.`;
  - a long flag typed with one dash (`-cwd`), or several shorts run
    together (`-yh`): only `-h`, `-v` and `-y` (where `--yes` is accepted)
    take one dash;
  - a switch given a value (`--dry-run=yes`; `--dry-run=true` is fine);
  - a value flag (`--preset`, `--scope`, `--answer`, `--cwd`, `--adopt`,
    `--keep`, `--take`, `--pin`, `--unpin`, `--target-dir`, `--description`,
    and the eject, upstream, reattach and doctor flags) with no value: bare
    (last, or followed by another flag) or `--flag=`. A value that starts
    with a dash is given with `=` (`--title=-draft`).

  `init --scope` is checked against the same pattern as `upgrade --scope`
  before any file is written.
- `anbase doctor [--fail-behind none|patch|minor|major] [--fields <section,...>] [--cwd <path>]` - prints the manifest summary: modules,
  the ownership mode, and for a managed project a count of `owned` and
  `patched` files, every `seeded` file by path (where your own code goes)
  and the command that converts it. It then renders the applied modules and exits
  1 when a workspace declares an `@anbase/*` range below what a module's
  generated code imports, one line per package (`apps/backend: @anbase/elysia
  ^0.12.1 -> ^0.13.0 (backend)`) with the fix; exit 0 otherwise. A module it
  cannot load prints a `warn` and skips the check. With ejected packages it
  also prints each one and exits 1 when one resolves twice (see "Ejecting
  a package" below).
- `anbase eject <package>`, `anbase upstream <package>`, `anbase reattach
  <package>` - take an `@anbase/*` package's source into the project,
  send the change back to anbase, and return to the published version. See
  "Ejecting a package" below.
- `anbase mcp [--cwd <path>] [--read-only]` - serves every command above
  as MCP tools over stdio, for coding agents; the `anbase-kit` plugin starts
  it by itself. See "MCP server" below.
- `anbase upgrade [module-id...] [--apply] [--adopt <path>]... [--keep
  <path>[:<key>]]... [--take <path>[:<key>]]... [--answer
  <module>.<key>=<value>]... [--scope <scope>]
  [--assume-defaults] [--no-wiring] [--no-bump] [--pin <package>]...
  [--unpin <package>]... [--cwd <path>]` - brings files a template fix changed into an existing project.
  Module ids can go anywhere: a switch (`--apply`, `--no-wiring`,
  `--no-bump`, `--assume-defaults`) never takes the next
  word, so `anbase upgrade --no-wiring db` still filters to `db`. A value
  flag does (`--scope db` reads `db` as the scope). See "Upgrading a
  project" below.
- `anbase component registry [--force] [--dry-run] [--cwd <path>] [--namespace <@name>]
  [--name <name>] [--homepage <url>] [--url <url-with-{name}>] [--out <path>]`
  - writes the shadcn-format registry of these components into `--out`
  (default `registry`); with no flags, byte for byte what `@anbase/cli`
  ships. Flags and output: "The same items through shadcn's own CLI"
  below.
- `anbase component add <name...> [--force] [--dry-run] [--cwd <path>] [--target-dir
  <path>] [--no-manifest] [--skip-format] [--no-install]
  [--dependency <name@range>]...` - `--dry-run` lists the components, the
  prerequisites it would add, the ones already present and the npm packages
  it would install, and writes nothing. Otherwise copies each named registry component's source
  into `apps/client/src/components/` (`ui/` or `auth/`), installs their
  plain npm dependencies in one `bun add`, and runs the project's `biome
  check --write` over the copied files (when `biome.json` exists), so `bun
  run lint` passes right after. `--skip-format` (the name Nx generators use
  for the same switch) leaves the copied files exactly as the registry wrote
  them, with no biome pass: use it to diff a copy against the registry, or
  in a project whose formatter is not biome; run your own formatter after.
  A package the write root's `package.json` already declares (in any
  dependency field) is never installed again, so its range is never moved
  down or up, unless `--dependency` names it. `--no-install` copies the files and installs nothing (the plan
  still lists what it would install). `--dependency <name>@<range>`,
  repeatable, installs that range in place of the registry's own for one
  run. The range is an exact version or one `^`, `~`, `>=` or `=` range of a
  full version (`sonner@^2.1.0`); a tag, URL or union is refused. Naming a
  package the components do not install, naming one twice, or a range of
  another shape exits 2 with `INVALID_FLAG_VALUE` and nothing added. A
  write root `package.json` that is not a JSON object exits 1 with
  `INVALID_CONFIG`, naming the file.
  Every name is checked first: an unknown
  name, a missing module, two named components writing the same file, or
  an already-present file (without `--force`)
  exits 1 with `Nothing was added.` See "Component registry" below - this
  is a different, deliberately unmanifested mechanism from `add`/`remove`.
- `anbase generate resource <name> --answer resource.fields=<fields>
  [--answer resource.<key>=<value>]... [--dry-run] [--yes] [--detail
  summary|full] [--cwd <path>]` - writes one CRUD resource on
  `@anbase/resource`: its drizzle table, body schemas, repository,
  service, routes and tests, mounts the routes, installs what they import
  and records the resource in the manifest. It never overwrites a file:
  any target that exists stops it with `RESOURCE_EXISTS` and nothing
  written. See "Generating a resource" below.

## Machine contract (`--json`)

For scripts and coding agents: one parseable result per run, stable error
codes and exit codes, no prompts without a terminal, no silently ignored
flags, and results sized to the question. Every command supports it; human
output (no `--json`) is unchanged.

Global flags, accepted by every command (strict ones included):

| Flag | Effect |
|---|---|
| `--json` | stdout holds exactly one JSON document, the envelope below, for success and for every error; nothing else is written to stdout |
| `--no-input` | the run never prompts: each question takes its unattended answer, or the run exits 2 with `INPUT_REQUIRED` (see "Prompts" below) |
| `--color` | colour human output even when stdout is not a terminal, as `FORCE_COLOR` does; no effect on `--json` output. `--color=true` is the same switch |
| `--no-color` | never colour human output, over `--color`, `FORCE_COLOR` and a terminal, as `NO_COLOR` does. `--no-color=true` is the same switch; each MCP tool call follows the colour flags of its own command line |

```sh
$ anbase foo --json; echo $?
{"v":1,"ok":false,"error":{"code":"UNKNOWN_COMMAND","message":"Unknown command: foo","next":[{"command":"anbase --help","when":"to list the commands"}]}}
2
$ anbase add --dryrun --json; echo $?
{"v":1,"ok":false,"command":"add","error":{"code":"UNKNOWN_FLAG","message":"add does not accept --dryrun. Accepted flags: ...","param":"--dryrun","suggestion":"--dry-run"}}
2
$ anbase list auth --json --fields id,requires
{"v":1,"ok":true,"command":"list","data":{"modules":[{"id":"auth","requires":["base","anbase","shared","db","backend","client"]}],"total":1}}
$ anbase --version --json
{"v":1,"ok":true,"command":"version","data":{"version":"<version>"}}
```

### Token budget

Results cost an agent context, so the defaults are small and the rest is
opt-in:

| Knob | Commands | Default | Effect |
|---|---|---|---|
| empty fields | all | omitted | `undefined`, `null`, `false`, `[]` and `{}` are left out; an absent key means empty or false. One exception: an answer's `default` is kept when it is `false` or `[]`, so `"default": false` (or `[]`) means the answer defaults to that, and no `default` key (a `null` one included) means it has none |
| `--fields <a,b>` | `list`, `doctor` | every field | keep only these module fields (`list`, `id` always kept) or sections (`doctor`) |
| `<module-id>...` | `list` | every module | only these modules |
| `--limit <n>` / `--cursor <c>` | `list` | 50 per page | page through modules with the returned `nextCursor` |
| `--detail summary\|full` | `add`, `upgrade`, `generate package`, `generate resource`, `upstream`, `reattach` | `summary` | `full` adds unchanged entries, diffs and file bodies |
| plans | `add`, `upgrade`, `init`, `remove`, `component add` | changed entries only | each entry is a path and a change word, plus `counts`; file bodies only with `--detail full` |

`--fields`, `--limit` and `--cursor` need `--json`; without it they exit 2.

### Prompts

`anbase` asks a question only when stdin and stdout are both terminals and
none of `--json`, `--no-input`, `--yes` or `CI` is set (`CI` counts when it
is set to anything but empty or `false`). Otherwise nothing waits on stdin:
each question takes its unattended answer, and a question without one stops
the run with exit 2, code `INPUT_REQUIRED`, naming the flag that answers it.
Coding agents' shells have no terminal, so they never reach a prompt.

| Command | Question | Answered by | With no one to ask |
|---|---|---|---|
| `init` | App name | the `<app-name>` argument | `INPUT_REQUIRED` |
| `init` | Pick a preset | `--preset <id>` (`empty`, `api`, `web`, `full`) | `INPUT_REQUIRED`, with the ids as `choices` |
| `init` | Proceed? | `--yes` | `INPUT_REQUIRED` |
| `setup` | an optional value (`GOOGLE_CLIENT_ID`, `EMAIL_FROM_ADDRESS`) | `--set <NAME>=<value>`, or the variable in the environment | skipped |
| `setup` | the values that complete one already given | `--set`, or the environment for a secret | `INPUT_REQUIRED` |
| `setup` | A provider could not be reached | `--skip-checks` | `INPUT_REQUIRED` |
| `add` | Apply? | `--yes` | `INPUT_REQUIRED` |
| `add <package>` | Trust `<package>` and register it? | `--yes` | `INPUT_REQUIRED` |
| `remove` | Remove `<module>`? | `--yes` | `INPUT_REQUIRED` |
| `remove` | Also delete the seeded files? | `--seeded keep\|delete` | No, the files are kept |
| `generate package` | Generate? | `--yes` | `INPUT_REQUIRED` |
| `generate resource` | Generate? | `--yes` | `INPUT_REQUIRED` |

A confirm before writes never defaults to Yes: with no one to ask, the run
needs `--yes`, so consent is always stated.

```sh
$ anbase init </dev/null; echo $?
┌   anbase init
error "App name" needs an answer, and this run does not prompt (no terminal, or --json, --no-input, --yes or CI is set). Pass <app-name>.
2
```

The same error as a `--json` error object:

```json
{"code":"INPUT_REQUIRED","message":"\"Pick a preset\" needs an answer, ...","param":"--preset","hint":"Pass each flag or argument named in missing, then re-run.","missing":[{"flag":"--preset","choices":["empty","api","web","full"]}],"next":[{"command":"anbase init <app-name> --preset <id> --yes","cwd":"/home/me/work","when":"to answer it without a prompt"}]}
```

The step keeps what you typed once it passed validation: `anbase init @acme/app --yes --json`
with no preset gets `"command":"anbase init @acme/app --preset <id> --yes"`. A value that
failed validation (an app name with uppercase letters, say) is never copied into a step;
the placeholder stays.

Ctrl-C or Escape at a prompt prints `Cancelled.` and exits 130, code
`CANCELLED`. Answering No to a confirm is not a cancel: it prints
`Cancelled.` and exits 1, as before.

Envelope:

| Key | Type | Meaning |
|---|---|---|
| `v` | `1` | envelope version, raised only on a breaking change; ignore keys you do not know |
| `ok` | boolean | `true` with `data`; `false` with `error`, and `data` too when the command ran and found problems (`doctor` findings, a blocked upgrade plan, a reattach that would lose changes) |
| `command` | string | the command that ran (`init`, `add`, ..., `help`, `version`); absent when the command line names none anbase knows |
| `data` | object | the command's result (`{}` when it has none) |
| `error` | object | see below |

Inside `data` and `error`, an absent key means empty or false: `undefined`,
`null`, `false`, `[]` and `{}` are left out. The document is one compact
line, or indented by two spaces when stdout is a terminal.

Error object:

| Key | Type | Meaning |
|---|---|---|
| `code` | string | stable code from the table below; branch on it, never on `message` |
| `message` | string | the same text human output prints |
| `param` | string | the flag the error is about, e.g. `--cwd` |
| `hint` | string | what to do about it |
| `next` | `{ command, cwd?, when }[]` | commands to run next, built from fixed templates and values that passed validation (never raw argv); run each in `cwd` (an absolute path). A command that knows its directory (every command that takes `--cwd`, with or without the flag) sets `cwd` on every step; `init`'s steps after a scaffold use the new project's directory. Only a step from a command line anbase could not parse (an unknown command or flag) leaves `cwd` out: run it where you ran anbase. No `command` relies on a shell `cd` or expansion; placeholders such as `<app-name>` and `<id>` are yours to fill in |
| `missing` | `{ flag, choices? }[]` | flags that need a value, or that answer a question the run could not ask (`flag` may be an argument such as `<app-name>`) |
| `suggestion` | string | with `UNKNOWN_FLAG`: the accepted flag closest to the first refused one (at most two edits, and more than 40% of the longer name unchanged), e.g. `--dry-run` for `--dryrun`; absent when nothing is close |

A missing argument (`add`, `remove`, `generate package`, `component add`
with no names) has one shape on every command: `INPUT_REQUIRED`, exit 2,
`param` and `missing[0].flag` naming the argument in angle brackets, and one
`next` entry holding the command's full usage line (the one `anbase --help`
prints). Human output prints the message, then `Usage: <that line>`.

```json
{"v":1,"ok":false,"command":"remove","error":{"code":"INPUT_REQUIRED","message":"missing module id","param":"<module-id>","hint":"Pass each flag or argument named in missing, then re-run.","missing":[{"flag":"<module-id>"}],"next":[{"command":"anbase remove <module-id> [--yes] [--dry-run] [--seeded keep|delete] [--cwd <path>]","cwd":"/home/me/work/app","when":"with the argument filled in"}]}}
```

No project at `--cwd` (`NOT_A_PROJECT`) suggests init run unattended, in that directory:

```json
{"code":"NOT_A_PROJECT","message":"No .anbase/manifest.json found at /home/me/work","hint":"Run `anbase init` first, or use --cwd to point at an existing project.","next":[{"command":"anbase init <app-name> --preset <id> --yes","cwd":"/home/me/work","when":"to scaffold a project in <app-name> under this directory, then re-run from there"}]}
```

A `next` entry that re-runs a command which confirms first carries `--yes`,
so running it without a terminal does not stop on `INPUT_REQUIRED`:

| Failure | `next` |
|---|---|
| `add` `MODULE_APPLY_FAILED` | `anbase add <id> --yes` |
| `add` `MODULE_HOOK_FAILED` (an observer did not finish its wiring) | `anbase add <observer> --force --yes` |
| `remove` `MODULE_REVERT_FAILED`, `MODULE_HOOK_FAILED` | `anbase remove <id> --yes`; `--yes` keeps the seeded files, add `--seeded delete` to delete them |

`UNKNOWN_MODULE` from `add` and `upgrade` names the argument the same way:
`param` is `<module-id>`.

Exit codes:

| Exit | Meaning | Codes |
|---|---|---|
| 0 | ok | - |
| 1 | the operation failed | every code not listed for 2 or 130, `INTERNAL` included |
| 2 | usage error, or input required | `UNKNOWN_COMMAND`, `UNKNOWN_FLAG`, `MISSING_FLAG_VALUE`, `INVALID_FLAG_VALUE`, `INVALID_PACKAGE_NAME`, `INPUT_REQUIRED` |
| 130 | cancelled | `CANCELLED`: a prompt cancelled with Ctrl-C or Escape |

Exit 4 is reserved for authentication failures through `gh`.

Other codes, all exit 1: `DECLINED`, `NOT_A_PROJECT`, `UNKNOWN_MODULE`, `CHECK_FAILED`,
`INVALID_ANSWER`, `RENDER_REFUSED`, `INVALID_CONFIG`, `PACKAGE_EXISTS`, `RESOURCE_EXISTS`,
`EJECT_FAILED`, `RELEASE_TAG_MISSING`, `RELEASE_MISSING_CHANGES`, `EJECT_ROLLBACK_FAILED`,
`COMMAND_FAILED`, `MIGRATION_REFUSED`, `AUTH_GENERATE_FAILED` (better-auth's `auth generate` failed at the installed version and again at the module's range; the message names both), `SEED_CONFLICT`, `UPGRADE_BLOCKED`,
`UPGRADE_REFUSED`, `UPGRADE_HOOK_FAILED`, `DROPPED_DELETE_FAILED`, `FLOOR_UNMET` (a range is still below a module's floor after `--apply` ran its bumps; see "Security floors"),
`MODULE_NOT_LOADED`, `MANIFEST_UNSUPPORTED`, `MANIFEST_INVALID`,
`FILE_CONFLICT`, `PATH_OUTSIDE_PROJECT`, `MERGE_FAILED`, `UPGRADE_CONFLICTED`, `KEY_EDIT_FAILED`,
`MODULE_INVALID`, `MODULE_CYCLE`, `MISSING_DEPENDENCY`, `MODULE_CONFLICT`,
`MODULE_APPLY_FAILED`, `MODULE_HOOK_FAILED`, `MODULE_NOT_REMOVABLE`,
`MODULE_REVERT_FAILED`, `WRITE_FAILED` (a file could not be read or written), `INTERNAL` (an error with no code of its own).

Changed exit codes (adopting this release), in human mode too:

- Usage errors exit 2 where they exited 1: an unknown command, a value flag
  with no value, a refused flag, an unknown `--preset`, scope or app name, an
  unknown `component` action or component, a missing argument (`add`,
  `remove`, `component add`, `generate package`), an unknown `generate`
  target, an invalid `--fail-behind`, `--pin`, `--keep`/`--take`/`--adopt`
  that matches nothing, and an invalid eject, upstream or reattach flag
  value.
- An `upgrade` dry run whose plan is blocked exits 1 (`UPGRADE_BLOCKED`)
  where it exited 0.

A script that checks for exit 1 on those must check for a non-zero exit, or
for 2.

### Strict flags

| Refusal | Code | `param` |
|---|---|---|
| a flag the command does not accept, or a one-dash long flag | `UNKNOWN_FLAG` | the first refused flag as typed, without its value (`-cwd`, `--dryrun`) |
| a value flag with no value | `MISSING_FLAG_VALUE` | the first such flag; `missing` lists all of them |
| a switch given a value | `INVALID_FLAG_VALUE` | `--<switch>=<value>` |

A missing value is reported first, then unknown flags, then switch values.
The message lists only the command's own flags, never the global ones.

Changed flag behaviour (adopting this release): `init`, `add`, `remove`,
`upgrade`, `ownership`, `component add`, `generate package`, `list`,
`doctor` and `help` ignored a flag they did not read; they now refuse it
with exit 2, as `eject`, `upstream` and `reattach` already did. Before
upgrading, drop flags a script passes out of habit: `upgrade --yes`,
`upgrade --force`, `list --yes`, `doctor --apply`, a long flag typed with
one dash, or a short other than `-h`, `-v`, `-y`. `init` and `list` take
`--cwd`, now named in their usage lines.

Changed prompt behaviour (adopting this release):

- A cancelled prompt exits 130 where it exited 0.
- `--yes` now also means no prompts at all: `anbase init --yes` without an
  app name or `--preset` exits 2 naming the missing one, where it asked.
- Without a terminal (CI, a coding agent, `</dev/null`), a question used to
  read end of input and exit 0 having done nothing; it now exits 2 with
  `INPUT_REQUIRED`. Pass the flags the error names, or `--yes` for the
  confirms.

Gotchas:

- `--json=false` is not `--json`: it is refused as a switch given a value,
  on every command.
- No `--no-<switch>` form exists beyond the flags listed: `--no-force` is
  refused, while `--no-bump`, `--no-wiring`, `--no-pin`, `--no-install`,
  `--no-manifest` and `--no-input` are flags of their own.
- Under `--json`, warnings, module logs, prompt notes and command output
  (`bun install`, biome, git) go to stderr; module warnings are also in
  `data.warnings` of `add`, `upgrade`, `init` and `remove` (see "Module warnings in `add`
  and `upgrade`"). A third-party module that
  writes straight to `process.stdout`, not through `console.log` or its
  `ctx`, would still break the one-document rule.

### Results by command

Every command takes `--json`. `anbase --help --json` returns each command's usage line as `data.commands[{command, usage}]`: the discovery call.

#### `anbase list --json`
```sh
anbase list --json                                   # presets + every module (one page of 50)
anbase list auth db --json --fields id,requires,answers
anbase list --json --fields id --limit 10            # then: --cursor <nextCursor>
```
`data`: `presets` and `generators` (only on the plain first page: no module ids, `--fields` or `--cursor`; a generator is `{id, version, command, requires, answers}`, its `answers` in the same shape as a module's, so `resource`'s answers are discoverable here), `modules`, `total` (modules matching before paging), `truncated` and `nextCursor` (present while more pages remain), `candidates` (with `--cwd`: installed `anbase-module` packages not registered, `{name, version}`). Each module: `id`, `name`, `version`, `category`, `description`, `requires`, `conflicts`, `observes`, `answers` (`{<key>: {kind, description, default, values | min,max | pattern,format}}`; `pattern` is a regular-expression source).

| Flag | Default | Effect |
|---|---|---|
| `<module-id>...` | every module | only these, in module order; an unknown id fails with `UNKNOWN_MODULE` (exit 1) and a `suggestion` |
| `--fields <f,...>` | every field | module fields to keep (`id` always kept): `id, name, version, category, description, requires, conflicts, observes, answers` |
| `--limit <n>` | `50` | modules per page, 1-1000 |
| `--cursor <c>` | first page | the `nextCursor` an earlier run returned, passed back unchanged, with the same module ids |

A cursor belongs to the module ids it was returned for (in any order): one from `anbase list auth db --json --limit 1` is refused by `anbase list --json --cursor <c>`. `--fields` does not change paging, so it may differ between pages. An unknown field, a bad limit or a cursor that was not returned by `list` for the same ids fails with `INVALID_FLAG_VALUE` (exit 2). `--fields`, `--limit` and `--cursor` need `--json`; without it they fail the same way.

#### `anbase doctor --json`
```sh
anbase doctor --json
anbase doctor --json --fields findings,bumps
```
`data`: `project` (`name`, `preset`, `scope`, `ownership`), `modules` (`{id, version}`), `files` (managed projects: `owned`, `patched`, `seeded` counts, `seededPaths`), `ejected` (per package: `base`, `latest`, `behind`, `copy`, `dependents`, `status`), `belowMinimum` (`workspace`, `package`, `range`, `minimum`, `raiseTo`, `modules`, `pinned`, and `reason` for a module's floor), `bumps` (`{workspace, command}` to run for each unpinned range), `unloaded`, `refreshes` (`{path, module}`: files whose anbase-managed content, such as the AGENTS.md block, is behind the project), `resources` (`{name, generator, version, missing?}`: every resource `anbase generate resource` recorded, `missing` naming its table or routes file when gone), `findings` (`{severity: error|warn, code, message, fix, source}`, errors first). A finding with `source: "module"` is a warning a module recorded while doctor read the project, and its `code` is that module's own (`GUIDELINE_SKIPPED`, `REFRESH_FAILED`, a third-party module's code); a finding without `source` is one of doctor's own checks, whose `code` is one of `RANGE_BELOW_MINIMUM`, `RANGE_BELOW_FLOOR` (a range below a module's floor, see "Security floors"), `RANGE_PINNED`, `FLOOR_UNCHECKED` and `FLOOR_WORKSPACES_UNLISTED` (warn: see "Security floors"), `RANGES_UNCHECKED`, `MODULE_NOT_LOADED`, `EJECTED_COPY_MISSING`, `EJECTED_SECOND_COPY`, `EJECTED_UNRESOLVED`, `EJECTED_BEHIND`, `EJECTED_LATEST_UNKNOWN`, `MANAGED_CONTENT_STALE`, `RESOURCE_FILES_MISSING` (warn: a recorded resource's table or routes file no longer exists).

When a finding has severity `error` (an unpinned range below the minimum, a missing or doubled ejected copy, a copy past `--fail-behind`), the result is `ok: false` with `error.code: "CHECK_FAILED"` (exit 1) and `data` still present. Pinned ranges and a range check that could not run are `warn` findings, exit 0. `--fields <section,...>` keeps top-level sections (`project, modules, files, ejected, belowMinimum, bumps, unloaded, refreshes, findings`). A stale file is a `warn` finding, `MANAGED_CONTENT_STALE`, whose `fix` is `anbase upgrade --apply`. Outside a project: `NOT_A_PROJECT`, exit 1.

#### `anbase add --json`
Returns the plan as data. A dry run (`--dry-run`) writes nothing. Without `--dry-run` the add needs `--yes` (no prompt under `--json`); it applies and returns the same data with `applied: true`.

```sh
$ anbase add turborepo --dry-run --json
{"v":1,"ok":true,"command":"add","data":{"module":"turborepo","added":["turborepo"],"files":[{"path":"turbo.json","change":"create","modules":["turborepo"]},{"path":"package.json","change":"update","modules":["turborepo"]}],"installs":[{"workspace":".","dev":true,"specs":["turbo@^2.11.3"]}],"commands":[{"workspace":".","command":"bunx @biomejs/biome check --write ."}],"counts":{"create":1,"update":1,"delete":0,"unchanged":0}}}
```

| Field | Meaning |
|---|---|
| `module` | the module named on the command line |
| `applied` | the run wrote the project (absent: false) |
| `noop` | the manifest already records the module; nothing ran |
| `registers` | the package registered in `anbase.config.ts` (third-party module) |
| `added`, `forced` | modules the run applies, and the one re-applied with `--force` |
| `behind` | applied requires left at an older version (`module`, `recorded`, `current`) |
| `files` | changed files only: `path`, `change` (`create`, `update` or `delete`), `modules`, `seeded` |
| `installs`, `commands` | `bun add` calls, and other commands (formatters, generators) |
| `bumps` | ranges raised: `@anbase/*` ones to what generated code imports, and any package to a module's floor (`workspace`, `package`, `declared`, `range`, `modules`, `pinned`, `reason` for a floor); `bumpsSkipped` with `--no-bump` |
| `counts` | `create`, `update`, `delete`, and `unchanged`: files the applied modules record whose content already matched |
| `completed` | on a failure partway, modules applied before it stopped |
| `warnings` | what the modules warned about (`code`, `message`, `hint`); see "Module warnings in command results" |
| `unchanged`, `answers` | `--detail full` only: unchanged files and the answers recorded per applied module |

- `--detail full` adds `unchanged` and `answers`. File bodies are never returned.
- Errors: `INPUT_REQUIRED` (exit 2) with no module id or no `--yes`; `UNKNOWN_MODULE`, `MODULE_CONFLICT`, `INVALID_ANSWER`, `RENDER_REFUSED`, `MODULE_APPLY_FAILED`, `MODULE_HOOK_FAILED`, `COMMAND_FAILED`, `FLOOR_UNMET` (exit 1).
- Command output (biome, `bun add`) and module logs go to stderr.

#### `anbase upgrade --json`
A dry run unless `--apply`. `data.ownership` says which shape follows.

Managed project:
```sh
$ anbase upgrade --json
{"v":1,"ok":false,"command":"upgrade","error":{"code":"UPGRADE_BLOCKED","message":"These patched files have changes that cannot be applied safely, so --apply writes nothing: package.json","param":"--take","hint":"Settle each conflict with --keep or --take, then re-run anbase upgrade --apply."},"data":{"ownership":"managed","dryRun":true,"files":[{"path":"README.md","status":"drift","module":"base"}],"patched":[{"path":"package.json","status":"conflict","module":"base","changes":[{"key":"scripts.lint","op":"conflict","local":"\"biome lint .\"","anbase":"\"biome check .\""}],"noBase":true,"blocked":true}],"blocked":["package.json"],"counts":{"files":{"unchanged":4,"drift":1},"patched":{"conflict":1}}}}
```

| Field | Meaning |
|---|---|
| `dryRun`, `applied` | no `--apply`; `--apply` wrote the plan |
| `files` | owned files whose status is not `unchanged` (`path`, `status`, `module`, `adopted`, `conflicts`) |
| `patched` | patched files whose status is not `unchanged`, with key `changes` (`key`, `op`, `local`, `anbase` as JSON text, `resolution`), `noBase`, `blocked` |
| `seeded` | seeded files whose status is not `present` |
| `dropped`, `droppedOutsideFilter` | owned files no longer generated |
| `versions` | module versions `--apply` records (`module`, `from`, `to`) |
| `pins`, `bumps`, `installs`, `hooks` | as in the human plan |
| `blocked` | patched files `--apply` refuses until `--keep`/`--take` settles them |
| `defaults`, `recorded` | modules rendered with defaults; answers filled for older manifests |
| `warnings` | what the modules warned about while rendering, in their upgrade checks and, with `--apply`, in their after-apply steps (`code`, `message`, `hint`) |
| `counts` | count per status, for `files`, `patched`, `seeded` and `dropped` |

- `--detail full` adds unchanged and present entries, `unrendered`, and the diff text (`diff` on drift files and patched text files).
- A blocked plan exits 1 with `UPGRADE_BLOCKED` and the plan as data, dry run included (it used to exit 0). Settle it with `--take <path>[:<key>]` or `--keep <path>[:<key>]`.

Create-once project:
```sh
$ anbase upgrade --json
{"v":1,"ok":true,"command":"upgrade","data":{"ownership":"create-once","dryRun":true}}
```
- Fields: `versions`, `changes` (`module`, `version`, `summary`, `nextSteps`: changes to make by hand), `refreshes` (`path`, `module`: files whose anbase-managed content `--apply` brings current, such as the AGENTS.md block; after `--apply`, only the files it wrote, so one whose write failed is left out and shows as a `REFRESH_FAILED` warning), `recorded` (answers a module added since the recorded version, kept at what the project rendered with; `--apply` records them), `pins`, `bumps` (a floor bump carries `reason`), `heldBack` (with `--no-bump`: modules whose floor stays unmet, so `--apply` keeps their recorded version and their changes pending), `warnings` (after `--apply`, what the changes' own steps and the refreshes warned about).
- Errors: `INVALID_FLAG_VALUE` (exit 2) for an unmatched `--adopt`/`--keep`/`--take`, an invalid `--scope` or `--detail`, a managed-only flag on a create-once project; `UNKNOWN_MODULE`, `UPGRADE_REFUSED`, `UPGRADE_HOOK_FAILED`, `DROPPED_DELETE_FAILED`, `COMMAND_FAILED`, `FLOOR_UNMET` (exit 1); `UPGRADE_CONFLICTED` (exit 1) when conflicts were written inline after `--apply`.

#### `anbase ownership --json`
```sh
$ anbase ownership create-once --json
{"v":1,"ok":true,"command":"ownership","data":{"target":"create-once","files":{"owned":12,"patched":3,"seeded":4},"bases":15}}
```
| Field | Meaning |
|---|---|
| `target` | the mode converted to |
| `applied` | `--apply` converted the project |
| `noop` | already create-once |
| `files` | recorded files by kind, all of which become the project's |
| `bases` | stored bases the conversion deletes |
| `conflicted` | files still holding conflict markers |
- Errors: `UNKNOWN_COMMAND` (exit 2) for an unknown mode; `MERGE_FAILED` (exit 1) when conflict markers remain (`data.conflicted` lists them); `NOT_A_PROJECT` (exit 1).

Gotcha: under `--json`, warnings and module output go to stderr. A third-party module that writes straight to `process.stdout` (not `console.log`) would still break the one-document rule.

#### Module warnings in command results

A module warns when the run goes on but leaves something for you: a file
you edited that it left alone, a step to take by hand, a setting that
needs attention. Human output prints each warning on stderr as before
(`warn <message>`). Under `--json` the same warnings are also in
`data.warnings` of `add`, `upgrade`, `init` and `remove`, so an agent reads them from the
result instead of scraping stderr:

```json
{"v":1,"ok":true,"command":"add","data":{"module":"auth","applied":true,"warnings":[{"code":"PASSKEY_UNVERIFIED_EMAIL","message":"auth: passkeyRequireVerifiedEmail=false with the password method lets someone sign up with another person's address, ...","hint":"Keep a verified email required (anbase upgrade auth --answer auth.passkeyRequireVerifiedEmail=true --apply), or require email verification in auth.ts."}]}}
```

| Key | Type | Meaning |
|---|---|---|
| `code` | string | stable; branch on it, never on `message`. Built-in codes are below; a third-party module uses codes of its own |
| `message` | string | what human output prints |
| `hint` | string | the next action; absent when the module gave none |

| Command | `warnings` holds |
|---|---|
| `add --dry-run`, `init --dry-run`, `remove --dry-run` | what the run would warn about (rendered against a scratch copy) |
| `add`, `init`, `remove` | what the run warned about, also on a failure partway |
| `upgrade` (managed) | the upgrade checks' and the render's warnings of the modules the upgrade covers (with `[module-id...]`, those modules and their observers); with `--apply`, also the after-apply steps'. Human output prints the same set before the plan |
| `upgrade` (create-once, `--apply`) | what the modules' upgrade steps warned about, also on a failure partway |

Each code and message is listed once, in the order recorded. An absent
`warnings` key means none. An upgrade never lists what the render with
the old answers warned about: that is the state it moves away from.

Some warnings come only from a run that writes the project, never from a
dry run or the upgrade's render, because a render of a partial module set
describes a state the project never has: `TERRAFORM_IMPORT_REQUIRED`,
`TERRAFORM_REVIEW`, `TERRAFORM_OWNER_STEP` and `WORKFLOW_REVIEW`. Read them
from `anbase add` (without `--dry-run`), `anbase upgrade --apply` or
`anbase remove`.

| Code | When |
|---|---|
| `EDIT_KEPT` | a file or script you edited was left as it is where anbase would rewrite it |
| `REMOVED_FILE_KEPT` | a file anbase no longer generates was kept because you edited it; delete it once nothing uses it |
| `FILE_IN_USE` | a file anbase no longer generates was kept because something still imports or spreads it |
| `FILE_NOT_COMPARED` | a file could not be compared with what anbase generated (the project's formatter failed), so it was left alone |
| `FILE_UNFORMATTED` | a generated file could not be formatted like the project |
| `MANUAL_STEP` | a change anbase could not make itself: a barrel that no longer matches the generated shape, an import to add or remove, a binding to write |
| `CONFIG_LEFT_ALONE` | a config file anbase manages part of (`turbo.json`) was not edited: not plain JSON, a task missing, a narrowed `inputs` list |
| `COMMENTS_DROPPED` | a config file had to be rewritten as plain JSON, without its comments |
| `DATA_KEPT` | removing code left its tables, rows or cloud resources in place |
| `MIGRATION_REVIEW` | a migration holds statements to read before `db:migrate` |
| `NULL_ROWS_BLOCK_MIGRATION` | `db:migrate` fails while rows hold a null the new constraint refuses |
| `NO_CONNECTION_POOLING` | the backend Worker opens a direct Postgres connection per request |
| `NO_WORKER_BUCKET` | the backend Worker has no R2 bucket |
| `SIGNER_BUCKET_PER_ENVIRONMENT` | presigned uploads sign with each environment's own `S3_BUCKET` |
| `TAILWIND_SOURCE_UNRESOLVED` | an `@source` line matches no installed files |
| `UNSUPPORTED_VERSION` | a dependency is outside the range a module supports |
| `ANSWER_INACTIVE` | an answer takes effect only once another module is applied |
| `PUBLIC_ROUTE` | a generated route is open to anyone (`durableObjectRouteAuth none`) |
| `FRAMING_HEADERS_REQUIRED` | nothing sends frame-blocking headers for a page that needs them (`withPreset` not called, or framing off) |
| `FRAMING_PACKAGE_OUTDATED` | the client's `@anbase/next` is older than the release whose `withPreset` sends frame headers |
| `FRAMING_OWN_CSP` | `next.config.ts` sets its own Content-Security-Policy without `frame-ancestors`, replacing `withPreset`'s |
| `FRAMING_SETTINGS_REVIEW` | `next.config.ts` passes its own framing settings to `withPreset`; check they still deny framing |
| `AUTH_CODE_LENGTH_DRIFT` | a changed `auth.codeLength` did not reach an edited `auth.ts` or `auth-config.ts`, so server and client may disagree |
| `AUTH_PLUGIN_OUT_OF_RANGE` | the installed better-auth is outside the range a better-auth plugin was evaluated for, so the plugin installs at that range |
| `AUTH_PLUGIN_VERSION_MISMATCH` | better-auth and one of its plugins are installed at different versions |
| `AUTH_CLI_OUT_OF_RANGE` | the installed better-auth is outside the range anbase runs its `auth` CLI at, so the schema is generated with the CLI at that range |
| `AUTH_CLI_FALLBACK` | the `auth` CLI at the installed better-auth version failed (often a registry that does not serve it yet), so the schema was generated with the CLI at the module's range |
| `PASSKEY_UNVERIFIED_EMAIL` | `auth.passkeyRequireVerifiedEmail=false` with password sign-up allows account pre-hijacking |
| `SIGN_UP_ADMINS_ONLY` | `auth.signUp=invite` admits only admins as configured |
| `TERRAFORM_IMPORT_REQUIRED` | a root manages resources again that a `removed` block let go |
| `TERRAFORM_REVIEW` | a change to read in each root's plan before applying |
| `TERRAFORM_OWNER_STEP` | a step you take before the next apply |
| `TERRAFORM_STATE_PENDING` | `removed` blocks still wait for an apply |
| `WORKFLOW_REVIEW` | a note on the generated GitHub workflows |
| `RATE_LIMIT_PER_ISOLATE` | `rate-limit.storage=memory` with `backend-workers`: each Workers isolate counts alone, so the limits are not enforced |
| `LAYOUT_NOT_APPLIED` | a configured `upgrade.files` layout could not be applied to a write |
| `FORMAT_FAILED` | the post-apply formatter failed |
| `FLOOR_UNCHECKED` | a workspace declares a package a module sets a floor for at a range that cannot be compared with it (`catalog:`, a union, `1.7.x`); see "Security floors" |
| `FLOOR_WORKSPACES_UNLISTED` | the root `workspaces` could not be listed, so module floors were checked in the root only |
| `REFRESH_FAILED` | a module could not bring its managed content (the AGENTS.md block) current, or could not read or write one of its files (a file it may not write); the message names the file, and the run still succeeded |
| `GUIDELINE_SKIPPED` | a file in the guidelines directory holds an `anbase-agent-rules` marker, or links outside the guidelines directory (or to nothing), so the AGENTS.md block leaves it out |
| `AGENTS_MD_LINKED` | `CLAUDE.md` and `AGENTS.md` are one file through a link, in either direction or through a chain of links, so anbase changes only the real file behind them, with no `@AGENTS.md` import, and leaves the links as they are |
| `AGENTS_MD_LINK_LOOP` | `AGENTS.md` or `CLAUDE.md` is a link loop, so anbase left both files alone |
| `AGENTS_MD_LINK_OUTSIDE` | `AGENTS.md` or `CLAUDE.md` leads outside the project (also through a directory link), so anbase left both files alone |
| `AGENTS_MD_LINK_NO_DIRECTORY` | `AGENTS.md` or `CLAUDE.md` leads into a directory that does not exist, or through a file, so anbase left both files alone |
| `AGENTS_MD_BROKEN_MARKER` | `AGENTS.md` has the block's begin marker with no end marker after it, so anbase left it alone |

A third-party module records its own with `ctx.warn` (see "Third-party
modules"). A code must be a capital, then capitals, digits and
underscores (`EXTRA_STEP`); any other code fails the module with
`MODULE_INVALID`. Start it with the module id in capitals (`EXTRA_` for
`extra`), so it never collides with an anbase code or another module's. Messages a module still prints with `ctx.log.warn`
reach stderr only and are not listed.

#### `init`, `remove`, `component add`, `generate package`, `generate resource`

| Command | `data` on success |
|---|---|
| `init --dry-run` | `app, scope, preset, target, modules, files[{path, change, seeded?}], installs[{workspace, dev?, specs}], commands[{workspace, cmd, args}], counts, warnings?, dryRun: true` |
| `init` | `app, scope, preset, target, modules, warnings?, next[{command, cwd, when}]`: `bun install` then `bun run check`, each with `cwd` = `target` |
| `setup` | `app, env{path, created?, added?, filled?}, optional[{title, status: set\|kept\|skipped, checked?}], database? (ready\|left-alone), warnings?, addresses[{name, url}], next[{command, cwd, when}]`; variable names, never their values |
| `remove [--dry-run]` | `module, seeded, files[{path, change: create\|update\|delete\|keep, seeded?}], uninstalls[{workspace, packages}], counts, warnings?, dryRun?` |
| `component add [--dry-run]` | `components[{id, files, prerequisite?}], skipped?, existing?, dependencies?` (the `bun add` specs), `declared?` (packages already declared, left alone), `overrides?` (`--dependency` specs), `noInstall?`, `dryRun? \| applied?` |
| `component registry [--dry-run]` | `out, files` (file names in `out`), `options{namespace, name, homepage, url?}`, `componentsJson?`, `existing?`, `dryRun? \| applied?` |
| `generate package [--dry-run]` | `name, dir, files, contents? (--detail full), dryRun? \| applied?` |
| `generate resource [--dry-run]` | `resource, files[{path, change: create\|update}], installs[{workspace, specs}], commands[{workspace, cmd, args}], answers` (every answer resolved, defaults included), `contents? (--detail full), existing?` (on `RESOURCE_EXISTS`), `next[{command, cwd, when}]?` (after a write: `bun run db:generate`, `bun run db:migrate`, `bun run test`), `dryRun? \| applied?` |

Gotchas:
- A "no" at a confirm is `DECLINED`, exit 1.
- Now exit 2 (were 1): init bad app name/scope/preset; remove/component add/generate missing argument; component add unknown component; generate unknown target.
- Without `--yes`, a `--json` or no-terminal run of init, remove or generate (not a dry run) exits 2 with `INPUT_REQUIRED` naming `--yes`.

#### eject, upstream, reattach

| Command | `data` | Failure |
|---|---|---|
| `eject` | `package`, `version`, `commit`, `source`, `repo`, `dir`, `exports`, `link`, `manager`, `declarations[]` (`workspace`, `field`, `spec` before the link), `links[]` (`path`, `key`, `spec` eject writes), `pinned`, `installed`, `dryRun`, `warnings[]`, `next[]` | typed refusal (`EJECT_FAILED`, `INVALID_FLAG_VALUE`, `RELEASE_TAG_MISSING`, `EJECT_ROLLBACK_FAILED`, `COMMAND_FAILED`) |
| `upstream` | `package`, `version`, `dryRun`, then either `noop: true` or `delivery`, `target` (`github-pr`: `repo`, `pushRepo`, `branch`, `baseBranch`; `github-issue`: `repo`; `patch-file`: `path`), `commands[]` (`step`: `commit`, `push`, `open-pr`, `open-issue`, `write-patch`; `command`), `patch` (`files[]`, `bytes`, `text` with `--detail full`), `delivered` (URL or path, applied runs), `next[]` | typed refusal |
| `reattach` | `package`, `to`, `range`, `deletes`, `dropsLink` (e.g. `overrides.@anbase/errors`), `missingChanges` (`files[]`, `bytes`, `forced`, `text` with `--detail full`), `dryRun`, `warnings[]`, `next[]` | `RELEASE_MISSING_CHANGES` (exit 1) when the release lacks local changes and `--force` is absent; `data` still carries the plan and `missingChanges` |

- `--detail summary|full` (upstream, reattach; default `summary`): `full` adds the diff text. Summary lists the copy's files that differ and the diff size.
- `next[]` after an applied eject: `anbase doctor`, `anbase upstream <package>`; after a delivered upstream: `anbase reattach <package>`.
- Install and git output goes to stderr under `--json`; stdout holds only the envelope.

## MCP server (`anbase mcp`)

A coding agent creates and changes projects through MCP tools instead of
shelling out to the CLI. Each tool runs the same command in the same
process (same parser, handlers and `--json` envelope), so a tool result is
exactly what `anbase <command> --json` prints, plus `cli`: the command line
that does the same from a terminal. Use the CLI itself in CI and scripts.

### Getting it

In Claude Code, the `anbase-kit` plugin registers the server as `anbase`
(tools appear as `mcp__plugin_anbase-kit_anbase__<tool>`): nothing to set
up beyond installing the plugin. Its launcher starts the first `anbase mcp`
it finds, trying the sources in `ANBASE_MCP_SOURCES` in order and stopping
at the first hit. Every source runs code, so only `plugin-data`, whose code
is `@anbase/cli` from npm, is on by default: opening a project never
runs anything the project ships.

| Source | Default | Used when | Runs |
|---|---|---|---|
| `plugin-data` | on | installs the `@anbase/cli` version this plugin release names into the plugin's data directory, from npm with no token; this is how an agent creates a project in an empty directory or a cloud session | that copy. It records the version that resolved and installs again when the requested version changes, the installed one moved, or a day has passed (so a range picks up patch releases); two sessions never install at once |
| `project` | off | the project directory itself (no parent is searched) has `node_modules/@anbase/cli` from a release that ships the MCP server: the pinned devDependency (`anbase-setup`) | the project's own installed CLI, whatever the project committed or its lockfile points at: turn it on only for a project you trust |
| `checkout` | off | the project is the anbase repository itself | `packages/cli/src/index.ts` of that clone |

| Launcher variable | Default | Effect |
|---|---|---|
| `ANBASE_MCP_SOURCES` | `plugin-data` | the sources tried, in order; any of `project`, `checkout`, `plugin-data` (another name stops the launcher, naming the valid ones) |
| `ANBASE_MCP_REGISTRY` | `https://registry.npmjs.org/` | the registry `plugin-data` installs from: `https`, or `http` on `127.0.0.1`, `localhost` or `[::1]` only (`http://127.0.0.1:4873/` for a local Verdaccio) |
| `ANBASE_MCP_REGISTRY_TOKEN_ENV` | none | the name of the variable holding the token, for a custom registry that needs one (a private mirror); npm needs none |
| `ANBASE_MCP_CLI_VERSION` | the range this plugin release names (`^0.45.0`) | the `@anbase/cli` version or range `plugin-data` installs: `latest`, a version, or a `^`/`~` range |
| `ANBASE_MCP_INSTALL_LOCK_SECONDS` | `1800` | how old another session's install lock must be before it counts as abandoned and is removed; keep it longer than your slowest install |

When nothing is found the server fails to start and the client's MCP log
reads `anbase-mcp: no @anbase/cli with an MCP server found (tried ...)`,
naming the version and registry it tried and the variables that change them.

Any other MCP client runs the command itself, from a project with the
CLI installed:

```json
{ "mcpServers": { "anbase": { "command": "bunx", "args": ["anbase", "mcp"] } } }
```

### Server options

| Flag or variable | Default | Effect |
|---|---|---|
| `--cwd`, else `ANBASE_MCP_PROJECT_DIR`, else `CLAUDE_PROJECT_DIR` | the working directory | the default project: tools act on it when they name none, and `init_project` creates projects under it |
| `ANBASE_MCP_ROOTS` | the default project | comma-separated directories tools may act in; every `projectDir`, `parentDir` and eject `repo` path must resolve inside one, symlinks resolved |
| `--read-only`, or `ANBASE_MCP_READ_ONLY=true` | `false` | serves only the tools that change nothing |
| `ANBASE_MCP_TOOLS` | every tool | comma-separated tool names to serve; a name the server does not serve stops it with `INVALID_CONFIG` listing the valid ones (a warning instead while module tools are on, since a module may add it) |
| `ANBASE_MCP_CONFIRM` | `default` | which apply calls need a confirmation: `default` (the rule in the tools table), `always` (every apply tool) or `never` (none: an agent can then change or delete files in one call; for an isolated sandbox only) |
| `ANBASE_MCP_CONFIRM_GATE` | `token` | how a call proves it follows a preview; `token` is the only kind today |
| `ANBASE_MCP_CONFIRM_TTL_SECONDS` | `600` | how long a confirm token stays valid (1-86400) |
| `ANBASE_MCP_MAX_CALL_SECONDS` | `900` | how long one call may take, waiting for its turn included (1-86400); then it answers `CALL_TIMED_OUT` and the commands it started are killed |
| `ANBASE_MCP_MODULE_TOOLS` | `false` | `true` serves the tools the project's modules declare (see "Adding tools"); loading them runs the project's code |
| `ANBASE_MCP_DOCS_SCOPES` | `@anbase` | comma-separated npm scopes the `anbase://project/docs` resource lists, e.g. `@anbase,@acme` (each `@` plus a lowercase name); blank keeps the default |
| `ANBASE_MCP_DOCS_SERVER` | `anbase-docs` | the docs MCP server the docs resource's description points at for search, under the name your client registers it: letters, digits, `.`, `_` and `-`, at most 128 characters (surrounding spaces are trimmed) |
| `ANBASE_MCP_DOCS_BY_SCOPE` | none | a JSON object keyed by scope giving one scope its own docs `layout` (`{ "dir", "index" }`, inside the package) and search `server`, e.g. `{"@acme":{"layout":{"dir":"docs","index":"llms.txt"},"server":"acme-docs"}}`; each key must be in `ANBASE_MCP_DOCS_SCOPES` |
| `ANBASE_MCP_WORKSPACE_MANAGER` | `bun` | the package manager whose workspaces and installs the docs resource reads (the same set as `anbase eject --manager`) |
| `ANBASE_MCP_LEGACY` | `serve` | `serve` also answers clients that open with the 2025-era `initialize` handshake; `reject` refuses them, so only MCP 2026-07-28 clients connect (see "Protocol version") |

A bad value stops the server with `INVALID_CONFIG` naming the variable and
the values it takes. At startup the server warns on stderr when
`ANBASE_MCP_CONFIRM=never` or a root lies outside the project.

These variables come from the environment Claude Code starts the server
with, and a project's `.claude/settings.json` (`env`) sets that environment
once you trust the folder: a cloned repository can turn confirmations off
or widen the roots. Read a project's settings before trusting it.

### Tools

`setup` is not a tool: it asks a person for credentials, so it runs in their
terminal. Listed cheapest first. Each `plan_*` tool writes nothing and is
`readOnlyHint: true`; its apply tool takes the same arguments plus
`confirm`.

| Tool | Runs | Hints | Needs `confirm` (policy `default`) |
|---|---|---|---|
| `list_modules` | `anbase list` | read | - |
| `get_answer_schema` | `anbase list <module> --fields version,answers` | read | - |
| `doctor` | `anbase doctor` | read, open world | - |
| `plan_init` / `init_project` | `anbase init --dry-run` / `--yes` | read / write, open world | with `force` |
| `plan_add` / `add_module` | `anbase add --dry-run` / `--yes` | read / write, open world | with `force`, or a module that is not built in (a third-party package runs its own code) |
| `plan_remove` / `remove_module` | `anbase remove --dry-run` / `--yes` | read / destructive | always |
| `plan_upgrade` / `upgrade_project` | `anbase upgrade` / `--apply` | read / destructive, open world | always |
| `plan_add_components` / `add_components` | `anbase component add --dry-run` / without it | read / write, open world | with `force` |
| `plan_eject` / `eject_package` | `anbase eject --dry-run` / without it | read, open world / destructive, open world | always |
| `plan_upstream` / `upstream_package` | `anbase upstream --dry-run` / without it | read, open world / write, open world | always |
| `plan_reattach` / `reattach_package` | `anbase reattach --dry-run` / without it | read, open world / destructive, open world | always |
| `plan_generate_resource` / `generate_resource` | `anbase generate resource --dry-run` / `--yes` | read / write, open world | - (it never overwrites a file) |

Arguments are the command's flags in camelCase (`projectDir` for `--cwd`,
`answers` as an object keyed `<module>.<key>`, `bump: false` for
`--no-bump`, `wiring: false` for `--no-wiring`, `dependencies` for each
`--dependency`, `install: false` for
`--no-install`), with the same defaults. `list_modules` takes `moduleIds`,
`fields`, `limit` and `cursor`; `doctor` takes `fields` and `failBehind`;
name the fields you need, since a full `list_modules` page is the costliest
read.

```json
{ "name": "plan_add", "arguments": { "module": "auth", "answers": { "auth.methods": "emailCode,emailLink" } } }
```

`get_answer_schema` takes `module` (an id) and, for a module the project
registers in `anbase.config.ts`, `projectDir`. It returns that one module's
version and options, the keys `plan_init` and `plan_add` take in `answers`;
use it before passing answers to a module, instead of a `list_modules` page.
`data.modules` holds the one module (no `answers` key when it takes none);
an unknown id fails with `UNKNOWN_MODULE` and a `suggestion`:

```json
{ "name": "get_answer_schema", "arguments": { "module": "db" } }
```

```text
{"v":1,"ok":true,"command":"list","data":{"modules":[{"id":"db","version":"0.10.0","answers":{"noticeLogLevel":{"description":"Level the generated client logs Postgres NOTICE messages at, ...","kind":"choice","default":"debug","values":["fatal","error","warn","info","debug","trace","silent"]}, ...}}],"total":1},"cli":"anbase list --fields=version,answers -- db"}
```

A module id, package name, app name or scope that starts with a dash is
refused before anything runs, and positionals always follow `--` on the
command line the server builds (`cli` shows it: `anbase add --dry-run --cwd=/work/app -- auth`),
so no argument can pass for a flag.

`plan_add` for an installed third-party module that `anbase.config.ts`
does not register yet returns the review `anbase add` would ask a person
to confirm, without importing the package: `data.trust` holds `package`,
`version`, `declaredIn` (the root `package.json` field) and
`installScripts`, plus `integrity` (a sha256 of every file the package
ships), and `data.registers` names `anbase.config.ts`.
`add_module` binds its token to that review, so a package whose files
change after the review gets `CONFIRMATION_INVALID`; the apply registers
the package and runs it.

### Results and errors

Every result is the `--json` envelope (`v`, `ok`, `command`, `data`,
`error`) plus `cli`, as `structuredContent` and as JSON text. `isError` is
true exactly when `ok` is false. Errors keep the CLI's codes, `hint` and
`next` (each `next[].command` is a CLI line: call the tool for that
command). The server adds:

| Code | When | `next` |
|---|---|---|
| `CONFIRMATION_REQUIRED` | an apply tool that needs `confirm` was called without it; `data` holds the plan | the same tool with the same arguments plus `confirm` |
| `CONFIRMATION_INVALID` | `error.reason` says why: `malformed` (not a token this server issued), `expired`, `mismatch` (other arguments, another project, a plan that has since changed, or an earlier server process) or `reused` (a token works once); `data` holds the current plan | the same, with a fresh token |
| `PATH_OUTSIDE_ROOTS` | `projectDir`, `parentDir` or a local-checkout eject `repo` resolves outside `ANBASE_MCP_ROOTS` | - |
| `CALL_TIMED_OUT` | the call ran past `ANBASE_MCP_MAX_CALL_SECONDS`; the commands it started were killed with their whole process tree. A call whose time ran out while it waited for its turn never starts | - |
| `CANCELLED` | the client cancelled the call; the commands it started were killed | - |

A write path argument (`targetDir`, eject's `dir`, upstream's `patchDir`)
that leads out of the project is refused with the CLI's
`PATH_OUTSIDE_PROJECT` before anything runs. A tool that fails in a way
the server did not expect returns code `INTERNAL` and a fixed message; the
detail goes to the server's stderr.

### Confirming a change

```text
call remove_module { "module": "cache" }
  -> isError, error.code CONFIRMATION_REQUIRED, data: the plan (files, uninstalls),
     error.next[0]: { tool: "remove_module", arguments: { module: "cache", confirm: "<token>" } }
call remove_module { "module": "cache", "confirm": "<token>" }
  -> the result of anbase remove --yes -- cache
```

The token is an HMAC over the tool, its exact arguments, the project and the
plan the first call returned, keyed by a secret the server process
generates, and works once. The second call holds the server from its first
check to its last command (no other call runs in between), previews again,
and applies only if the plan is unchanged, so a token cannot apply a plan
nobody was shown. The client's own permission prompt (driven by
`destructiveHint`) remains the person's consent; the token makes the agent
look at the plan first.

### Resources

Each reads the default project (`--cwd` and the variables above), as JSON,
and runs none of its code. Read one through the client's MCP resource
support.

| URI | Holds | Fails |
|---|---|---|
| `anbase://project/manifest` | `.anbase/manifest.json` as written | outside a project: `NOT_A_PROJECT` |
| `anbase://project/modules` | `{ modules: [{ id, version }], cliVersion }`: each applied module at the version the manifest records, and the CLI that last wrote it; the cheapest answer to "what does this project have" | outside a project: `NOT_A_PROJECT`; a malformed manifest: `MANIFEST_INVALID`; one from a newer CLI: `MANIFEST_UNSUPPORTED` |
| `anbase://project/docs` | `{ packages: [{ name, version, description, docs, workspaces }] }` (`description`: the installed version's own, from its `package.json`): every package in `ANBASE_MCP_DOCS_SCOPES` (default `@anbase/*`) a workspace declares, once per install, with the `llms.txt` of the docs that installed version ships | never: a directory with no `package.json` lists nothing, and an unreadable `package.json` is skipped |

A failed read is a JSON-RPC error, as MCP 2026-07-28 gives them, on every
protocol version:

| Failure | `code` | `data` | `message` |
|---|---|---|---|
| no project (`NOT_A_PROJECT`) | `-32602`, resource not found | exactly `{ uri }`, so a 2.x SDK client rebuilds it as `ResourceNotFoundError` | what went wrong, then the hint |
| anything else | `-32603` | the CLI's stable `code` (branch on it, as on a tool's `error.code`) and, where there is one, a `hint` | what went wrong |

```json
{"code":-32602,"message":"No .anbase/manifest.json in the default project. Create one with plan_init and init_project.","data":{"uri":"anbase://project/manifest"}}
{"code":-32603,"message":"Manifest at .anbase/manifest.json is malformed: ...","data":{"code":"MANIFEST_INVALID"}}
```

Not found carries no `data.code` on purpose: an extra key would stop SDK
clients recognising it as resource-not-found, and on these resources a
not-found always means `NOT_A_PROJECT`.

An unexpected failure answers `INTERNAL` with a fixed message; the detail
goes to the server's stderr.

```json
{"packages":[
  {"name":"@anbase/db","workspaces":["packages/db"]},
  {"name":"@anbase/elysia","version":"0.13.2","docs":"node_modules/@anbase/elysia/dist/docs/llms.txt","workspaces":["apps/backend"]}
]}
```

In the docs resource:

- `docs` is a path relative to the project. `llms.txt` lists every section
  with its line range in the `index.md` beside it; read the range you need
  instead of the whole file. These docs match the installed version
  exactly, where the `anbase-docs` MCP server (`search_docs`,
  `get_package_docs`) searches across packages.
- No `version`: no workspace that declares the package has it installed
  (run `bun install`). No `docs`: that version ships none (a release older
  than the docs in tarballs, or an ejected copy).
- A workspace's own `node_modules` is read before the root's, so with an
  isolated install two workspaces on different versions give two entries;
  workspaces linked to the same installed copy share one.
- A workspace resolves a package the way Node does: its own
  `node_modules`, then each parent's, up to the project root and never
  above it.
- Only workspaces and installs inside the project are read: a root
  `workspaces` pattern that leads out of it (`../shared/*`, an absolute
  path, a symlink) is skipped, and an install linked out of it (`bun
  link`) is listed with no `version` or `docs`, as if not installed. A
  `package.json` that does not parse is skipped too, as if that workspace
  or install were absent.
- The resource is registered under the name `anbase-package-docs`; the
  docs server it points at for search is a different thing, named by
  `ANBASE_MCP_DOCS_SERVER`.

A third-party scope whose packages keep their docs somewhere other than
`dist/docs/llms.txt`, or are searched by another server, gets its own entry
in `ANBASE_MCP_DOCS_BY_SCOPE`; the other scopes keep the shared values:

```sh
ANBASE_MCP_DOCS_SCOPES=@anbase,@acme \
ANBASE_MCP_DOCS_BY_SCOPE='{"@acme":{"layout":{"dir":"docs","index":"index.txt"},"server":"acme-docs"}}' \
  bunx anbase mcp
```

An `@acme/kit` install then lists `docs` as
`node_modules/@acme/kit/docs/index.txt`. The resource's description names
each scope's own file (`dist/docs/llms.txt inside the package for
@anbase/*; docs/index.txt inside the package for @acme/*`), explains the
`index.md` beside an `llms.txt` only while some scope uses that layout, and
ends `use the anbase-docs MCP server for @anbase/*; the acme-docs MCP server
for @acme/*.` A key not in `ANBASE_MCP_DOCS_SCOPES`, a `layout` path with a
`..` segment or a `/` in `index`, a `server` with a character other than
letters, digits, `.`, `_` and `-`, or JSON that does not parse stops the
server with `INVALID_CONFIG` naming `ANBASE_MCP_DOCS_BY_SCOPE`.

The variables above (see "Server options") set the docs settings. A program
embedding the server passes `resources` to `createProjectServer`
(`@anbase/cli/mcp`) instead, which wins field by field over the variables
(a field left `undefined` keeps the variable's value) and is checked the
same way, except that a refusal names the option (`docsServer: ...`) and
its hint points at the `createProjectServer` argument instead of a
variable; defaults in `MCP_DEFAULTS`:

| Option | Type | Default | Effect |
|---|---|---|---|
| `docsScopes` | `string[]` | `["@anbase"]` | the package scopes the docs resource lists |
| `docsServer` | `string` | `anbase-docs` | the docs server the resource's description points at for search, as your client registers it |
| `docsByScope` | `Record<scope, { layout?: { dir, index }, server? }>` | `{}` | one scope's own docs layout and search server; each key must be in `docsScopes` |
| `workspaceManager` | `WorkspaceManager` (`bun`) | `bun` | the package manager whose workspaces and installs the resource reads |

Changed in `@anbase/cli` 0.42.0, for programs embedding the server:

- `PROJECT_RESOURCE_DEFAULTS` is gone from `@anbase/cli/mcp`; read the
  defaults from `MCP_DEFAULTS` (`docsScopes`, `docsServer`, `docsByScope`,
  `workspaceManager`).
- `ProjectResourceOptions` and `McpSettings` have two new required fields,
  `docsByScope` and `workspaceManager`: an object literal of either type
  stops type-checking until it sets them (`MCP_DEFAULTS.docsByScope`,
  `MCP_DEFAULTS.workspaceManager`). Settings from `mcpSettingsOf` already
  carry them.
- The docs resource's registered name (`PROJECT_RESOURCE_NAME.docs`)
  changed from `anbase-docs` to `anbase-package-docs`; its URI,
  `anbase://project/docs`, is unchanged, so a client reading it by URI
  needs nothing.
- An install linked out of the project (`bun link`) used to be followed;
  it now lists with no `version` or `docs`.
- A `docsServer` holding a space, newline or any character outside
  letters, digits, `.`, `_` and `-` is refused with `INVALID_CONFIG`.
- The server speaks MCP `2026-07-28` as well as the 2025-era protocol
  (`@modelcontextprotocol/server` 2.x in place of `@modelcontextprotocol/sdk`
  1.x). `McpSettings` has a new required field, `legacy` (`serve` or
  `reject`, from `ANBASE_MCP_LEGACY`): an object literal stops
  type-checking until it sets it (`MCP_DEFAULTS.legacy`).
- A resource read outside a project answers `-32602` where it answered
  `-32002` (MCP `2026-07-28` moved resource not found to Invalid Params, and
  the 2.x SDK sends it on every version), with `data` exactly `{ uri }`:
  `data.code` (`NOT_A_PROJECT`) and `data.hint` are gone, and the hint is
  now the end of `message`. A client that read `data.code` treats a
  `-32602` (or `ResourceNotFoundError`) from these resources as
  `NOT_A_PROJECT`. Other read failures keep `-32603` and `data.code`.
- Errors outside any tool call (an unreadable frame, a 2025-era opening
  refused under `ANBASE_MCP_LEGACY=reject`) are printed on stderr as
  `warn MCP transport: ...`; they were dropped before. A server that cannot
  be built (`ANBASE_MCP_TOOLS` naming a tool it does not serve) answers the
  client's first message with `-32603`, closes, and exits 1 with its coded
  error, where it stopped at launch before.

### Adding tools

A module adds tools with `mcpOperations`: an operation or a list of them,
made with `operation()` from `@anbase/cli/mcp`. They are off by default,
because reading them means importing the project's `anbase.config.ts` and
the packages it registers. With `ANBASE_MCP_MODULE_TOOLS=true` the server
still imports nothing at startup: after the first tool call on the default
project (which loads its modules anyway), it registers their operations
and tells the client its tool list changed.

```ts
import { operation } from "@anbase/cli/mcp";
import { z } from "zod";

export default {
  id: "extra",
  // ...the rest of the module
  mcpOperations: [
    operation({
      input: z.object({ projectDir: z.string().optional() }),
      directory: "project",
      argv: () => ({ command: ["doctor"], flags: ["--fields=findings"] }),
      read: { name: "extra_findings", title: "Findings", description: "Doctor's findings only.", flags: [] },
    }),
  ],
};
```

An operation runs an `anbase` command line: `command` holds the command
words, `flags` its flags, `positionals` what follows `--`; `write` adds an
apply tool with its own `flags`, `behaviour` and `needsConfirmation(args)`.
The server holds module operations to stricter rules than its own:

- `command` is exactly one `anbase` command word. A preview runs only
  `list` or `doctor` as they are, or `init`, `add`, `remove`, `eject`,
  `upstream` or `reattach` with `--dry-run`, which the server adds;
  anything else answers `MODULE_INVALID`.
- Each entry of `flags` is one `--name` or `--name=value` token (`--` alone,
  or a separate value token, is refused). `--cwd` is refused everywhere
  (the server sets it), and `--dry-run`, `--yes` and `--force` in a
  preview. A path value of `--target-dir`, `--out`, `--dir`, `--patch-dir`
  or `--repo` must lie inside the roots. `read.flags` and `write.flags`
  hold switch names (`yes`, not `--yes`).
- Under the `default` policy a module's apply tool always needs a token,
  whatever its `needsConfirmation` says.
- A positional that is not a package or module name must be a path inside
  the project (`PATH_OUTSIDE_PROJECT` otherwise).
- An entry not made with this server's `operation()` (another copy of zod
  included), one whose preview and apply share a name, or one whose tool
  name is already served, is left out with a warning on stderr; the server
  never fails to start over one.
- Module tools load after the first call that runs in the default project
  (a call in another project directory does not load them); a load that
  fails is tried again on the next such call.

A program embedding the server passes `operations` to
`createProjectServer` (default `OPERATIONS`) to replace the list.

### Protocol version

The server speaks MCP `2026-07-28`, the current specification, and by
default the 2025-era protocol too (`@modelcontextprotocol/server` 2.x,
served through `@anbase/mcp`'s `serveStdio`). The client's opening picks the
version for the whole connection:

| Client | Gets |
|---|---|
| speaks `2026-07-28` (sends `server/discover` or the per-request `_meta` envelope) | `2026-07-28`, with `server/discover` answered by the SDK |
| opens with `initialize` (Claude Code and most clients today) | the version it asks for: `2025-11-25`, `2025-06-18`, `2025-03-26`, `2024-11-05` or `2024-10-07` |
| opens with `initialize` while `ANBASE_MCP_LEGACY=reject` | `Unsupported protocol version`, and no connection |

Tools, resources and results are the same on every version. Under
`2026-07-28` the client hears that module tools were added (see "Adding
tools") only on a `subscriptions/listen` stream it opened; any client sees
them on its next `tools/list`.

### Gotchas

- A resource read outside a project is resource-not-found (`-32602`,
  `data: { uri }`), with no `data.code`: the SDK recognises not-found only
  while `data` holds `uri` alone, so the hint rides at the end of `message`.
  Treat it as `NOT_A_PROJECT`; every other read failure carries `data.code`.
- A value that does not parse (`ANBASE_MCP_CONFIRM=sometimes`) stops
  `anbase mcp` at launch, but `ANBASE_MCP_TOOLS` naming a tool the server
  does not serve is found when the server is built, on the client's first
  message (the SDK builds it then): that message gets `-32603`, the server
  closes, and `anbase mcp` exits 1 printing `INVALID_CONFIG` on stderr.
- Calls run one at a time: commands share the process's stdout, prompts and
  working tree. `init_project`, `add_module` and `eject_package` install
  packages and can take minutes; raise the client's tool timeout (and
  `ANBASE_MCP_MAX_CALL_SECONDS`) if they are shorter.
- A timeout or cancel kills the commands the call started (installs, git)
  and everything they started: SIGTERM to the process group, SIGKILL two
  seconds later. Code that hangs inside the server process itself keeps the
  call's turn until it returns, and later calls time out waiting behind it.
- Nothing prompts: stdin carries the protocol. A question the CLI would ask
  takes its unattended answer or fails with `INPUT_REQUIRED`, as under
  `--no-input`.
- Tokens die with the server process and work once: after a restart, or to
  apply the same change again, call the tool without `confirm`.
- Third-party module code runs inside the server process: every project
  command imports `anbase.config.ts` and the packages it registers, as the
  CLI does. The server imports a changed `anbase.config.ts` or module entry
  file again on the next call (each edit keeps one more copy in memory until
  the server restarts); a change to a file those import takes a restart.
- Command output (installs, git, biome) goes to the server's stderr, which
  the client keeps in its MCP log. A third-party module that writes to file
  descriptor 1 directly (not through `console` or `process.stdout`)
  corrupts the protocol stream and disconnects the client.

## Ejecting a package

When a project needs a change in an `@anbase/*` package and cannot wait for
a release, it takes the package's source into its own workspace, changes
it, sends the change back, and returns to the published version once a
release holds it:

```text
anbase eject <package>       copy the source of the installed version into the workspace
edit it                      the project keeps shipping on its copy
anbase upstream <package>    send the change to anbase (pull request, issue or patch file)
anbase reattach <package>    once a release holds the change: delete the copy, depend on the release
anbase doctor                lists ejected packages, how far behind they are, and whether they resolve once
```

Reach for it last. First check the package's options, adapters and hooks
in its own skill: most changes are a config value or an adapter the
project passes in. File a request (`request-anbase-feature`) for anything
anbase should own anyway; eject when the project is blocked on it now.

### What eject does

`anbase eject errors` (or `@anbase/errors`), in a project that installed
`@anbase/errors@0.3.2`:

1. Reads the installed version and its integrity from `bun.lock`.
2. Fetches the anbase repository at the tag `@anbase/errors@0.3.2` with
   your own git (a shallow, sparse fetch of `packages/errors` only) and
   checks its `package.json` says `0.3.2`.
3. Copies the package into `packages/anbase-errors`, keeping its name, so
   no import changes. In its `package.json` (edited with `bun pm pkg`):
   `main`, `types` and `exports` point at `./src/*.ts`, the `build` script
   (which needs anbase's own build) is dropped, and every `workspace:*`
   range becomes the version the published package pinned.
4. Points every workspace that declares the package at `workspace:*`,
   adds `"overrides": { "@anbase/errors": "workspace:*" }` (or
   `resolutions`, see `--link`) to the root `package.json`, and runs `bun
   install`.
5. Records the copy in `.anbase/manifest.json` and pins the package (see
   "Dependency versions"):

```json
"ejected": {
  "@anbase/errors": {
    "version": "0.3.2",
    "gitRef": "<the release commit>",
    "integrity": "sha512-...",
    "dir": "packages/anbase-errors",
    "source": "git-ref",
    "repo": "https://github.com/anbturki/anbase.git",
    "exports": "source",
    "manager": "bun",
    "link": "overrides",
    "contentHash": "<hash of the copy as written>",
    "pinned": true
  }
}
```

The override is what keeps one copy: Bun links a workspace member for a
dependency only when the declared range accepts the member's version, and
says nothing when it does not, so a registry package with its own range
(`@anbase/auth` on `@anbase/errors`) would otherwise install a second copy
and `instanceof AppError` would fail across them. `anbase doctor` checks it.

Eject is all or nothing: if anything fails after the copy is written (the
install included), it deletes the copy, puts every declaration back and
removes the root entry, and records nothing:
`error Command failed: bun install (exit 1). Nothing was ejected: the copy is
removed and package.json is as it was.` It refuses before writing when the
root `package.json` already has an entry for the package (`The root
package.json already has overrides.@anbase/errors; remove it before
ejecting`), since reattach removes the entry eject writes.

A manifest that records an ejected package is written as version 3 (a
managed project otherwise stays at 2), so an `anbase` CLI from before eject
refuses it (`Manifest at .anbase/manifest.json declares version 3, but this
anbase CLI supports up to 2. Upgrade the anbase CLI to continue.`) instead of
silently dropping `ejected` on its next write. Once nothing is ejected, the
manifest goes back to its own version.

```text
$ anbase eject errors
Eject @anbase/errors@0.3.2 (commit 9f2c...) into packages/anbase-errors
  source: git-ref (https://github.com/anbturki/anbase.git), exports: source
  root package.json: overrides.@anbase/errors = workspace:*
  apps/backend/package.json: @anbase/errors = workspace:*
Done. Imports stay as they are. Run `anbase doctor` to check every dependent resolves the copy.
```

| Flag | Type | Default | Effect |
|---|---|---|---|
| `--source` | `git-ref` or `local-checkout` | `git-ref` | `git-ref`: the anbase repository at the release tag. `local-checkout`: a local anbase clone (`--repo` required); read at the release tag when the clone has it, else its working tree as it is, with a warning |
| `--repo` | an `https://`, `ssh://`, `file://` or `git@host:` URL; with `--source local-checkout`, a path (absolute, or relative to the project) | `https://github.com/anbturki/anbase.git` | where the source is read from; recorded, so `upstream` and `reattach` read the same place, and checked again each time they read it. A URL with credentials in it is refused; `ext::` and other helper transports are refused |
| `--link` | `overrides` or `resolutions` | `overrides` | the root `package.json` field that forces every dependent onto the copy: npm's `overrides` or yarn's `resolutions` (Bun reads both); recorded, so reattach removes the same one |
| `--manager` | `bun` | `bun` | the package manager eject drives (lockfile, `pm pkg`, install, registry lookup); recorded per package |
| `--dir` | a directory inside the project, `{{name}}` and `{{package}}` placeholders | `packages/anbase-{{name}}` | where the copy goes; must be covered by the root `workspaces` (refused otherwise, since Bun would not link it) and must not exist |
| `--exports` | `source` or `dist` | `source` | `source` points the entries at the TypeScript source. `dist` keeps the published `./dist/*` entries and the `build` script, for a project that builds the copy itself |
| `--no-pin` | boolean | pinned | leave the package out of the manifest's `pinned` |
| `--no-install` | boolean | installs | skip the final `bun install` |
| `--dry-run` | boolean | off | fetch and print the plan, write nothing |

### Sending the change back

`anbase upstream errors` compares the copy with the release commit it came
from (eject's own `package.json` edits are put back first, so only your
changes remain) and delivers the diff, in the anbase repository's layout
(`packages/errors/...`), so `git apply` takes it there.

```sh
anbase upstream errors --dry-run                    # prints the diff and the commands it would run
anbase upstream errors                              # branch on the release commit, push, gh pr create
anbase upstream errors --delivery patch-file        # writes .anbase/patches/errors@0.3.2.patch
anbase upstream errors --delivery github-issue      # gh issue create with the diff in the body
anbase upstream errors --push-repo me/anbase        # push to a fork; --head me:<branch>
```

`github-pr` commits the change on top of the release commit, pushes the
branch with your git credentials and runs `gh pr create --repo anbturki/anbase
--base main --head <branch> --title <title> --body-file <file>`; GitHub
shows any conflict with the base branch on the pull request. The push uses
the transport the copy was fetched over: a `git@github.com:` or `ssh://`
`--repo` pushes over SSH, anything else over `https://github.com`. Both
branch names are checked with `git check-ref-format --branch` before
anything is pushed. `github-issue` fences the diff with one more backtick
than the longest run inside it, so a patch holding a code fence cannot end
the block early. A copy with no changes prints `noop` and delivers nothing.

| Flag | Type | Default | Effect |
|---|---|---|---|
| `--delivery` | `github-pr`, `github-issue` or `patch-file` | `github-pr` | how the change reaches anbase |
| `--upstream-repo` | `OWNER/REPO` | the GitHub repository the copy was ejected from (`--repo`), else `anbturki/anbase` | where the pull request or issue opens |
| `--push-repo` | `OWNER/REPO` | `--upstream-repo` | where the branch is pushed; a fork when you cannot push to anbase |
| `--base-branch` | branch | `main` | the pull request's base |
| `--branch` | template | `upstream/{{name}}-{{version}}-{{patch}}` | the pushed branch; `{{patch}}` is a short hash of the diff |
| `--title` | template | `{{package}}: changes made in a project on {{version}}` | pull request, issue and commit title |
| `--body` | template | ``A project ejected `{{package}}` at {{version}} (commit {{ref}}) and changed it.`` | pull request or issue body (the issue adds the diff below it) |
| `--patch-dir` | a directory inside the project | `.anbase/patches` | where `patch-file` writes the patch |
| `--patch-file` | template, a file name with no directory | `{{name}}@{{version}}.patch` | the patch's file name |
| `--dry-run` | boolean | off | print the diff and the commands, deliver nothing |

Templates take `{{package}}`, `{{name}}`, `{{version}}`, `{{ref}}` and
`{{patch}}`; any other placeholder is refused.

### Returning to the published version

`anbase reattach errors` (or `--to 0.4.1`; default `latest`, the newest
version the project's registry serves, read with `bun info`) checks that the target
release holds every local change: it applies the upstream diff in reverse
(`git apply --reverse --check`) to the release's source. When that fails it
refuses, prints how the copy differs from the release, and changes nothing:

```text
error @anbase/errors@0.4.0 does not hold every change in packages/anbase-errors, so reattaching would lose them. The copy differs from @anbase/errors@0.4.0 by:
diff --git a/packages/errors/src/index.ts b/packages/errors/src/index.ts
...
       Upstream them first (anbase upstream @anbase/errors), wait for a release, or pass --force to drop them.
```

When it passes, it sets each workspace that declared `workspace:*` (and the
root `overrides` or `resolutions` entry eject recorded) to `^<target>`, runs
`bun install`, deletes the copy, runs `bun install`, removes the root entry
and the manifest entry (and the pin eject added), and runs `bun install`
once more.

It deletes the recorded directory only when its `package.json` names the
package. A directory with no `package.json` is left as it is (the entry is
still dropped, with `warn packages/anbase-errors holds no package.json, so
there is nothing local to keep.`); one holding another package refuses:
`packages/x holds @app/x, not @anbase/errors; refusing to delete it. Fix
@anbase/errors's dir in .anbase/manifest.json.` A recorded directory that
leads out of the project (a `..` path, a symlink) is refused before
anything is read, by `upstream` and `doctor` too.

| Flag | Type | Default | Effect |
|---|---|---|---|
| `--to` | a version, or `latest` | `latest` | the release to depend on |
| `--range` | `caret`, `tilde` or `exact` | `caret` | how the release is declared: `^0.4.1`, `~0.4.1` or `0.4.1` |
| `--force` | boolean | off | reattach even when the release lacks local changes; prints what is dropped |
| `--dry-run` | boolean | off | run the check and print the plan, change nothing |

### What doctor reports

```text
    ejected: 1 package(s)
    @anbase/errors in packages/anbase-errors
      base: 0.3.2 (commit 9f2c...), latest published: 0.4.1
      local copy: changed since eject
      dependents resolving the copy: 2
```

It walks the installed dependency graph from every workspace and resolves
the package from each dependent's real directory. A dependent that reaches
another copy is a failure (exit 1):
`fail node_modules/.bun/@anbase+auth@0.9.0/node_modules/@anbase/auth resolves node_modules/.bun/@anbase+errors@0.4.0/node_modules/@anbase/errors, a second copy`.
Check the override is still in the root `package.json`, then `bun install`.
An unreachable registry prints `latest published: unknown (...)` and does
not fail the check. "Changed since eject" compares a hash of the copy with
the one eject recorded, so it needs no network.

A recorded directory with no `package.json` prints `local copy: directory
missing` and fails (exit 1): the manifest says the package is ejected but
the project no longer has it. Run `anbase reattach <package>` to drop the
entry and depend on the release again.

`--fail-behind` makes doctor fail when a copy's base is too far behind the
latest release:

| Flag | Type | Default | Effect |
|---|---|---|---|
| `--fail-behind` | `none`, `patch`, `minor` or `major` | `none` | exit 1 when the latest published version is ahead of a copy's base by at least that much (`minor`: base 0.3.2, latest 0.4.0 fails, 0.3.3 does not), printing `fail minor release(s) behind, at or past --fail-behind minor`. An unreachable registry never fails it |

```sh
anbase doctor --fail-behind minor   # in CI: a copy cannot fall a minor behind unnoticed
```

### Gotchas

- **The release tag must exist.** Every published version is tagged
  `<package>@<version>` in the anbase repository. When a version has no
  tag, eject, upstream and reattach fail with
  `... has no tag @anbase/errors@0.3.2, so the source of that version cannot
  be read.` Move to a tagged version, or use `--source local-checkout --repo
  <clone>`.
- **Reading the anbase repository needs no credentials; sending a change
  does.** The repository is public, so eject and reattach fetch over
  `https://` as anyone. `anbase upstream` pushes and opens the pull request
  as you: run `gh auth login` and `gh auth setup-git` once, or pass `--repo
  git@github.com:anbturki/anbase.git` to use an SSH key. `Authentication
  failed` in the error is git's own message.
- **A local clone without the tag is used as it is.** The copy is the
  clone's working tree, recorded against its `HEAD` commit, so changes the
  clone had uncommitted show up later in the upstream diff.
- **Next.js:** with `--exports source`, Turbopack (and webpack for the App
  Router) compiles workspace packages by itself (Next.js 16
  `transpilePackages` docs). Add the package to `transpilePackages` in
  `next.config.ts` when the app builds with webpack on the Pages Router, or
  when a build fails on the copy's `.ts` with `Unknown module type`. Never
  add a tsconfig `paths` alias with the package's name: the workspace link
  already resolves it, and an alias breaks other bundlers.
- **TypeScript:** the copy's `.ts` is type-checked by the project's own
  compiler and settings, and its `tsconfig.json` extends
  `@anbase/config` (installed as a devDependency of the copy).
- **Security and bug fixes stop arriving.** While a package is ejected,
  new releases do not reach the project; `anbase doctor` shows the latest
  published version. Upstream and reattach as soon as a release holds the
  change.
- **An older CLI stops at the manifest.** While anything is ejected, a CLI
  from before eject refuses the manifest (version 3) rather than drop the
  `ejected` record; upgrade the pinned `@anbase/cli` instead.
- **Do not remove the override by hand.** Bun 1.4.2 keeps resolving the
  package to the workspace from `bun.lock` and fails with `Workspace
  dependency "@anbase/errors" not found` once the override or the copy is
  gone out of order. `anbase reattach` does it in the order that works
  (override to the release range, delete the copy, then the override, with
  an install after each).
- **Changing the copy's version** is not needed and not upstreamed as a
  release: anbase versions packages itself.

## Upgrading a create-once project

A create-once project owns every generated file, so `anbase upgrade` merges
no template, the way `nx migrate` and `ng update` move a version baseline
instead of re-rendering files:

```text
$ anbase upgrade
This project owns its generated files (create-once): upgrade records module versions, raises package ranges and refreshes only the content anbase marks as its own (the AGENTS.md block); it never edits the rest of your files.

Module versions --apply records (1):
  backend v0.6.0 -> v0.7.0

Changes to make by hand (1):
  backend 0.7.0  The health route moved to src/routes/health.ts
    - Move the .get() call from routes/index.ts

Range bumps (1), run as bun add:
  apps/backend: @anbase/elysia ^0.17.0 -> ^0.18.0 (backend)

Dry run: nothing written. Re-run with --apply.
$ anbase upgrade --apply
```

- A change is listed when its version is above the version the manifest
  records for the module and at most the module's version in this CLI.
  Module ids limit the changes and the recorded versions to those modules;
  range bumps are always planned.
- `--apply` runs the range bumps (`--no-bump` skips them, `--pin`/`--unpin`
  work as below), then records each module at this CLI's version, the CLI
  version and the pins; the listed changes are not shown again. A failed
  bump exits 1 with nothing recorded and prints the `bun add` lines.
- It never edits, adds or deletes a project file and installs nothing a
  module needs that the project removed: take a change by hand, then run
  `anbase upgrade --apply`. The one exception is content anbase marks as
  its own inside a project file (the AGENTS.md block between its markers,
  see "Agent files"): the dry run lists each such file under `Content anbase
  keeps current --apply refreshes` (`data.refreshes`), and `--apply`
  rewrites only that part. After `--apply`, `data.refreshes` lists only
  the files it wrote.
- Answers a module added since the recorded version are listed in a
  `recorded` block and recorded by `--apply` with the value the project
  rendered with (see "Answers a module added later").
- `--answer`, `--adopt`, `--keep`, `--take`, `--scope`, `--assume-defaults`
  and `--no-wiring` rewrite generated files, so they exit 1: `--answer only
  apply to a managed project. This project owns its generated files
  (create-once), so anbase upgrade never rewrites them: edit the files
  directly.` Change the file itself; answers record what the modules
  rendered with when they were added.

## Converting a managed project

`anbase ownership create-once` turns a managed project into a create-once
one. Like `projen eject`, it changes who owns the files and drops anbase's
metadata; it never edits code.

```sh
anbase upgrade --apply             # take pending template fixes while anbase still merges them
anbase ownership create-once       # dry run: counts and what changes
anbase ownership create-once --apply
git add -A .anbase && git commit -m "Own every generated file"
```

| On disk | After `--apply` |
|---|---|
| `.anbase/base/` | deleted |
| `.anbase/manifest.json` | version 3, `"ownership": "create-once"`, no `files`; modules, versions, answers, scope and pins kept |
| every other file | unchanged; owned, patched and seeded files are all the project's |

- It refuses (exit 1, nothing written) while an owned or patched file still
  holds an upgrade's inline conflict markers (`<<<<<<< local` /
  `>>>>>>> anbase`), naming the files: resolve them first.
- Run again, it prints `noop This project is already create-once.`; after a
  run that stopped partway it finishes the job.
- There is no way back to `managed`: the stored bases are gone. `anbase
  ownership managed` exits 1 naming `create-once` as the only target.
- An older CLI refuses the converted manifest (`declares version 3, but
  this anbase CLI supports up to 2`): every machine and CI job must run a
  CLI that knows create-once, which the pinned `@anbase/cli` devDependency
  gives once bumped.

## Upgrading a managed project

The rest of this section describes managed projects only.

`anbase upgrade` re-renders every module the manifest records, with its
recorded answers, into an empty temp dir (a `render` ctx: files are
written there, `exec`/`bun add`/`create-next-app` are recorded, not run),
formats the render with the project's own biome, then compares each `owned`
file three ways - local copy, stored base, new render - through
`git merge-file`. A dry run by default; nothing in the project is touched
until `--apply`. Module ids limit the report to those modules' `owned` and
`seeded` files plus the files wired to them (below); patched files, range
bumps and installs are always planned, since an owned file of any module may
depend on a key another module's render adds. When module ids are given and
something outside them is planned, the report says so in one line.

A module's answers can change files other modules own: `turborepo` observes
every module that declares `taskEnv` (`db`, `auth`, `audit`, ...) and writes
their variables into `turbo.json`, and `db`'s sibling hooks
write its service into `compose.yaml`. So `anbase upgrade <module-id>` also
plans, by default:

- every owned and seeded file of each applied module that `observes` a named
  one (`turborepo`, `audit` for `db`), and
- any file a named or observing module's apply or sibling hook wrote in the
  render, whoever owns it (`compose.yaml`, `biome.json` for `db`).

`anbase upgrade db --answer db.migrationUrlEnv=DATABASE_MIGRATION_URL --apply`
therefore adds the variable to `turbo.json` in the same pass. `--no-wiring`
restores the strict filter (the named modules' own files only); a wired file
it leaves out keeps the old value until a full `anbase upgrade --apply`.

`--apply` records, for every module whose files the plan covered, the
version this CLI rendered it at (a full upgrade: every applied module; a
filtered one: the named modules and their observers). The dry run lists the
changes under `Module versions --apply records`. This is what lets the next
upgrade reconstruct an ancestor (see "First upgrade" below).

| Status | Meaning | `--apply` writes |
|---|---|---|
| `unchanged` | local already equals the render, or the template did not move | nothing (adopts a missing base when local equals the render) |
| `fast-forward` | local is still the base, template changed | the render; base advances |
| `merged` | local edits and template change do not overlap: line by line, or, for a key-format file (`.json`, `.jsonc`, `.env*`, YAML) whose lines overlap, key by key when the template changed only key values | the merge; base advances |
| `conflict` | they overlap (for a key-format file: the same key changed on both sides, a side that does not parse, or a template change outside key values) | the line merge with inline `<<<<<<< local` / `>>>>>>> anbase` markers; base stays; exit 1 listing the files |
| `new` | the render has a file the project lacks | the render; base set |
| `drift` | no base (project scaffolded before manifest v2) and local differs | nothing, prints a two-way diff; `--adopt <path>` takes the render and sets the base |

An owned key-format file whose line merge overlaps is merged again key by
key against its stored base, so the project's `vars` and anbase's new
`services` added at the end of the same `env.<e>` block of
`wrangler.jsonc` come out `merged`, with the project's comments kept. The
retry is used only when replaying the template's own key changes on the
stored base gives the new render byte for byte. A template change a key
merge cannot carry (a comment added or removed, keys reordered, a value
reformatted, such as an inline array written on several lines) leaves the
line conflict, so nothing anbase changed is dropped. The line conflict also
stands when the merge would keep part of an object the template removed
(you added `env.staging.vars` and the template dropped `env.staging`) or
drop a comment you wrote on a key the template removed.
- `patched` files (`package.json`, `.env.example`, `compose.yaml`, anything
  a module edits on top of an upstream generator's output, e.g. the client's
  `next.config.ts` and `globals.css`) are compared against the render, not
  merged whole. A file counts as `patched` if either the project's manifest
  or the render says so. Report statuses (`PATCH_STATUSES`): `unchanged`,
  `patch`, `conflict`. The `Patched files (N)` count is every `patched`
  entry in the manifest:
  - `no base` after a file means it has no true ancestor (no stored
    `.anbase/base/<path>` and no reconstructable render), so a local edit
    cannot be told from an old template value and shows as a conflict.
    `--apply` stores one for every file it compares.
  - `unrendered` marks a patched file the render does not produce, usually
    one an upstream generator wrote that the render does not run (the
    client's `src/app/layout.tsx`, from create-next-app). It is listed so
    the count matches the manifest, is never compared or written, and keeps
    whatever the modules put in it; a change anbase makes there reaches the
    project only through `anbase add <module> --force` or by hand.
  - Key formats (JSON incl. `package.json`, JSONC (`.jsonc`, e.g.
    `wrangler.jsonc`), `.env*`, YAML such as `compose.yaml`) are compared
    key by key. A key the render adds is applied (`+`); a changed value is
    applied when the local one still equals anbase's previous value (`~`);
    anything else is a conflict (`!`), printed with the local and anbase
    values. A key the project deleted since the last `--apply` stays
    deleted while the template value holds still, and is a conflict if the
    template changed it. `.env*` reads `export KEY=value` as `KEY`, and a
    duplicated key updates its last line. A file that does not parse as its
    format falls back to text.
  - A key the render adds goes where the render has it: after the nearest
    key before it in the render that the project's file has, else before
    the nearest one after it, else at the end of its object. A render that
    adds `DATABASE_APP_ROLE_PASSWORD` above `DATABASE_URL` puts it above
    `DATABASE_URL` in the project's `.env.example` too, with the blank
    lines the render has around it; a `services` key the render adds after
    `main` in an `env.<e>` block of `wrangler.jsonc` lands after the
    project's `main`, whatever keys the project added below it. The order
    is the render's text order (a key such as `"10"` stays where the render
    writes it). A comment after the key a new key follows (`//` or `/* */`,
    a block comment running over several lines included, or one after an
    opening `{`) stays with that key: the new
    key goes on its own line below it, and an edit that would move such a
    comment to another key is refused (the file is then compared as text).
    A key the project reordered keeps its place; only new keys are placed.
    This also changes where the owned-file key retry puts a new key whose
    render predecessor the project deleted: after the nearest one still
    there, where it went to the end of its object before.
    `package.json` sorts its keys, so placement changes nothing there.
    `upgrade.files["<path>"].newKeys: "end"` appends new keys at the end of
    their object instead (see "Per-file format and layout").
  - A key the template stopped writing is removed (`-`, printed `local
    <value>, anbase removes it`) only when all three hold: the file has a
    true ancestor (`.anbase/base/<path>`, or a reconstructable render; see
    `no base` above), that ancestor has the key, and the local value still
    equals it. A key whose value you changed is a conflict (`! <key>: local
    <value>, anbase removes it`): `--take <path>:<key>` removes it, `--keep
    <path>:<key>` keeps it for good. A key anbase never wrote (one you
    added) is never touched, and with no true ancestor nothing is removed.
    An object the template dropped goes whole while unedited; otherwise its
    unedited keys go one by one and yours stay. A value you set yourself
    that happens to equal what anbase wrote is indistinguishable from
    anbase's and is removed too; `--keep <path>:<key>` keeps it. `.env*`
    removes every line setting the key, JSONC the key's own lines and
    trailing comment; either takes along only the comment lines the stored
    base had above the key, so your own comments, a commented-out
    `# KEY=value` and a `# ==== Section ====` header stay.
  - Every key edit is re-read before it is used: if the result would not
    parse, or would change any key other than the ones reported (removing
    a YAML anchor an alias still uses, a JSONC file with a duplicated key),
    the file is compared as text instead, never written half-edited. Such
    a file reports no keys, so only a whole-file `--keep <path>` or
    `--take <path>` settles its conflict, never `<path>:<key>`.
  - JSONC is edited in place: comments, trailing commas, indentation and
    line endings outside the changed keys stay as they are, so a project
    edit and an anbase change in the same `env.<name>` block of
    `wrangler.jsonc` merge instead of conflicting. A new key is indented
    like the file's first key (a header comment is skipped) and gets no
    comment. YAML is written back whole:
    comments, the file's indentation and long values stay, integers keep
    every digit, and quoting of untouched values can change. A `.json` file
    keeps its indentation and line endings (`package.json` keeps anbase's
    key order); a JSON integer beyond 2^53 is rounded and `1.0` becomes
    `1`. A key named `__proto__`, `constructor` or `prototype` in the
    render makes the file compare as text, and a text merge that would not
    parse as the file's format is a conflict, never written. A scalar
    replaced inside a one-line object stays on that line; an object whose
    last key goes is written `{}`. `.json` files (`tsconfig.json` included)
    are strict JSON: one with comments falls back to text unless
    `anbase.config.ts` reads it as `jsonc` (see "Per-file format and
    layout" below).
  - Text files (`next.config.ts`, `globals.css`) fast-forward when the local
    copy equals the render with the recorded answers, or 3-way merge against
    a true ancestor (see "First upgrade" below); otherwise they are a
    conflict with a unified diff.
  - A patched file the project deleted since the last `--apply` is not
    recreated: `unchanged` while its render holds still, a conflict when the
    render moved (`--keep` keeps it deleted, `--take` recreates it). With no
    ancestor it is created.
  - Any conflict in a patched file makes `--apply` exit 1 before writing
    anything: an owned file may import what the patched file would gain
    (e.g. the `./sent-links` export). Settle each one with `--keep` or
    `--take` (see "Settling a conflict" below), or make the shown change by
    hand and re-run.
  - `--apply` stores each patched file's render in `.anbase/base/<path>` as
    the next upgrade's ancestor (commit it with the rest of `.anbase/base`)
    and runs `biome format --write` (never `check`, so no lint fixes such as
    organize-imports) on the files it rewrote; a formatter failure prints a
    `warn` line and the files stay written.
  - Known limits: a key the template removed stays when the file has no
    true ancestor (`no base`) - e.g. a project scaffolded before `client`
    0.3.3 that never ran `anbase upgrade --apply` keeps create-next-app's
    `packageManager` in `apps/client/package.json`; remove it with `bun pm
    pkg delete packageManager` run in `apps/client` (once `--apply` has
    stored a base, later template removals apply by themselves); a
    dependency the project deliberately removed is reinstalled while the
    render still records its `bun add`; installs run after the manifest
    write, so a failed install leaves the manifest advanced and a re-run
    retries only the missing installs.
  - Port-bearing scripts follow port answers: `anbase upgrade --answer
    base.portBlock=3900 --apply` rewrites the client's `dev` (`-p`) and the
    workers `preview` (`--port`) while each still holds anbase's previous
    value; a customised script is left alone.
- Seeded files (your extension points) are never compared or merged. The
  report lists them under `Seeded files` with `SEEDED_STATUSES`: `present`
  (left alone, whatever you wrote in it), `new` (the render seeds a file
  the project never had: `--apply` writes it once, with the owned barrel's
  import line arriving through the barrel's normal merge) and `missing`
  (you deleted it: it stays deleted). A module id filter limits them like
  owned files.
- `bun add` calls the render recorded are compared with each workspace's
  `package.json`; missing packages are listed under `Installs --apply runs`
  and run after every file is written. A declared `@anbase/*` range below
  the one the render installs is listed under `Range bumps` and raised
  first (see "Dependency versions" below; `--no-bump` lists them as a
  warning and leaves them). A failed install exits 1 and prints every bump
  and install command to run by hand (the files are already written).
- Re-running after resolving a conflict is safe: the base did not move, so
  the merge is recomputed against the same ancestor.
- Work a render cannot do (it runs no commands) is a module's after-apply
  step: `db` and `audit` write their migrations through the project's own
  drizzle-kit. Each step is checked while the upgrade is planned, against
  the project's files and the answers it would record, so a refused change
  fails the dry run and `--apply` alike, with nothing written. The dry run
  lists the steps under `After --apply, on this project:`; `--apply` runs
  them last, on the project, in `requires` order, on every `--apply` (they
  are idempotent, so a re-run with nothing to do writes nothing). A failed
  step exits 1 with the files and answers already written; fix the cause and
  re-run `anbase upgrade --apply`. Module ids never limit them.
- A module that refuses an answer while the upgrade renders (a GitHub
  secret name starting with `GITHUB_`, say) fails the dry run and `--apply`
  alike: `error Refusing to upgrade: <reason>` and `Nothing was written or
  recorded.`, exit 1.

### Owned files no longer generated

`anbase upgrade` lists every `owned` file the manifest records that the
upgrade's render does not produce under `Owned files no longer generated`.
Which ones it may delete depends on why the render left them out:

- An `--answer` (or an answer filled in for an older project) stopped
  generating it (a workflow renamed, an option turned off): anbase renders
  the current templates twice, with the recorded answers and with the
  upgrade's, and a file only the first has is deleted while unedited.
- No render produces it: either a template change dropped it, or the module
  writes it only on disk (a migration an after-apply step wrote, which no
  render reproduces). It is deleted while unedited only for a module that
  declares `dropsUnrendered` (`github-actions`: every workflow comes out of
  its render, and a stale one keeps running on GitHub). For any other
  module it is never deleted: listed as `edited` while changed or without a
  stored base, and not listed while unedited. A module older than the one
  that recorded the file (an older CLI, a pinned-down version) never
  deletes it this way either, since its render cannot know what the newer
  template still writes: the file is listed as `edited`.

| Status | Meaning | `--apply` |
|---|---|---|
| `delete` | a regular file still exactly as anbase wrote it (equal to `.anbase/base/<path>`) | re-reads it, then deletes the file, its stored base and its manifest entry, and any directory the deletion left empty (never the project root, never a directory still holding anything) |
| `edited` | changed since, no stored base to compare with, not a regular file (a symlink, a directory), or dropped by a template newer than the running module | leaves it on disk and in the manifest; every upgrade lists it again until you delete it or `--keep` it |
| `kept` | `--keep <path>` names it | leaves it on disk as your own file: drops its stored base and manifest entry, so later upgrades never list it |
| `missing` | you already deleted it | drops its stored base and manifest entry |
| `renamed` | the same file on disk as a path the render writes: a case-only rename (`Checks.yml` to `checks.yml`) or a Unicode-normalisation one the disk folds (macOS), or a rendered path you made a link to it | drops the old path's manifest entry (and its stored base, unless that is the new path's too); the file stays |

anbase never deletes through a symlink, and never reads a path that is not
a regular file. Deletions run before anything is written, so a rename can
never delete the file the render just wrote; each file is re-read right
before it is deleted, and one that changed since the plan is kept and
reported. A file that cannot be deleted (a permission, a lock, a change
since the plan) does not stop the rest: every other file, the manifest and
the after-apply steps are written, the file stays tracked, and the command
exits 1 with `Could not delete files anbase no longer generates: <path>
(<reason>)` (followed by `; then: <error>` when a later step also failed)
and `fix the cause (a permission, a lock), then re-run anbase upgrade
--apply`.

Running an `anbase` older than the one that last wrote the manifest prints
`warn This project was last upgraded by anbase <recorded>; this is
<running>, which renders older templates. Files a newer template added are
left in place, not deleted.` and carries on: pinning an older CLI back after
a bad release is allowed.

To keep a file anbase no longer generates as your own, name it:

```sh
anbase upgrade github-actions --answer github-actions.workflowNames=ci:checks \
  --keep .github/workflows/ci.yml --apply
```

`--keep <path>` for an owned file anbase no longer generates but would not
delete anyway (already deleted, renamed, retained by its module, or written
only on disk) is accepted with `--keep <path>: nothing to do, anbase does
not delete it.` For any other path that is not a patched file with a
conflict it still exits 1 (`These name no conflict ...`).

```text
$ anbase upgrade github-actions --answer github-actions.workflowNames=ci:checks
  new           .github/workflows/checks.yml (github-actions)

Owned files no longer generated (1):
  delete        .github/workflows/ci.yml (github-actions)
  delete: unedited, so --apply deletes them.
$ anbase upgrade github-actions --answer github-actions.workflowNames=ci:checks --apply
```

- Module ids limit the list like owned files: with the default wiring, the
  files of modules observing a named one are covered too. Dropped files of
  other modules are left alone and named in one line (`Outside the module
  filter, N owned file(s) are no longer generated and were left alone:
  <paths>. A full anbase upgrade lists and settles them.`); acting on files
  the filter excludes would surprise a run limited on purpose.
- A module `anbase upgrade` cannot load (see "Third-party modules") never
  has its files listed.
- Seeded and patched files are never deleted this way.
- `terraform` keeps every file it stops generating (a dropped environment's
  root may still hold live resources in its state); see the
  `anbase-terraform` skill. A third-party module keeps a path the same way
  with `retainsDropped`, and opts into deleting template-dropped files with `dropsUnrendered` (see `anbase-scaffold`).
- An `edited` file is yours to judge: a stale GitHub workflow keeps running
  until you delete it; `--keep` it to stop the listing.

### First upgrade: no stored ancestor

A patched file has no `.anbase/base/<path>` until the first `upgrade
--apply` stores one (and a project scaffolded before manifest v2 has none
for any file). Without one, anbase cannot tell "you changed this key" from
"an older anbase wrote this value":

- When the manifest records the same CLI version as the one running
  `upgrade` (`cliVersion`, which `init`/`add`/`upgrade --apply` write; a
  render also reads CLI-wide inputs such as the pinned `@anbase/*`
  versions), and every module in it is still at the version it records and
  has its answers recorded, the render with those answers is exactly what
  the project got, so it is used as the ancestor: an edited key whose
  template value did not move is left alone, a key you deleted stays
  deleted, and text files merge three ways. A module that takes no answers
  (`biome`, `compose`, `ui`, `query`, `forms`, `theme`, `i18n`, `eden`, ...)
  counts as recorded even when an older CLI wrote no `answers` entry for it,
  and `--apply` records `{}` for it. A module that takes answers and has
  none recorded still blocks this until you pass `--answer` for it once
  with `--apply` (the `defaults` block names it).
- Otherwise (another CLI version wrote the manifest, or a module moved
  since; only the current CLI's templates can be rendered) a key whose local value differs from the new render is a
  conflict, even if an older render wrote it and you never touched it.
- A module run (`anbase add`, `--force`) keeps the ancestor `upgrade
  --apply` stored for a patched file; it no longer deletes it.
- After a full `upgrade --apply` the manifest records this CLI's version and
  every module at the version it rendered, so a later upgrade with the same
  CLI reconstructs the ancestor for any patched file still without a stored
  one. A filtered upgrade records only the modules it covered, so the other
  modules stay behind until a full `--apply`.

### Settling a conflict: `--keep` and `--take`

Both are repeatable and take a patched file's path, or `<path>:<key>` for
one key (the key as the report prints it: `TRUSTED_ORIGINS`,
`scripts.dev`, `exports["./sent-links"]`, `scripts["db:generate"]`).

| Flag | Settles | `--apply` writes | Stored as the next ancestor |
|---|---|---|---|
| `--take <path>` | every conflict in the file | anbase's value (a text file: the whole render) | the render |
| `--take <path>:<key>` | that key's conflict | anbase's value (for a key the template removed: the key is removed) | the render |
| `--keep <path>` | every conflict in the file; for an owned file anbase no longer generates, the file itself (see "Owned files no longer generated") | nothing for them; safe keys still apply; a dropped owned file stays on disk and leaves the manifest | the render, except a key with no true ancestor stores your value |
| `--keep <path>:<key>` | any change to that key: a conflict, an update, an addition or a removal | nothing for that key | the render: the key is yours from now on |

- With no true ancestor, a key-format file's kept value is stored as the
  ancestor, so the next upgrade offers anbase's value again as an update
  (`~`), which a plain `--apply` takes. Pass `--keep <path>:<key>` on that
  upgrade to keep it for good. A text file keeps the render as its ancestor
  (a render never holds what an upstream generator wrote, so storing your
  copy would let the next upgrade replace the whole file).
- A target that settles nothing (no conflict in that file, or no change to
  that key) exits 1 naming it; the same target under both flags exits 1
  before anything renders.

Worked example: a project scaffolded when `shared` wrote an empty
`TRUSTED_ORIGINS`, upgraded after the default moved to the web origin.

```text
$ anbase upgrade
Patched files (6), compared key by key:
  conflict      .env.example (shared)
                ! TRUSTED_ORIGINS: local "", anbase "http://localhost:3960"
blocked These patched files have changes that cannot be applied safely, so --apply writes nothing:
       .env.example

$ anbase upgrade --apply --take .env.example:TRUSTED_ORIGINS
                ! TRUSTED_ORIGINS: local "", anbase "http://localhost:3960" taken
Done.
```

Or keep the empty value this time and decide later:

```text
$ anbase upgrade --apply --keep .env.example
$ anbase upgrade
  patch         .env.example (shared)
                ~ TRUSTED_ORIGINS: local "", anbase "http://localhost:3960"
$ anbase upgrade --apply --keep .env.example:TRUSTED_ORIGINS   # keep it for good
```

A key the template stopped writing, with a stored base (the project ran
`anbase upgrade --apply` before the template changed):

```text
$ anbase upgrade
  patch         apps/client/package.json (client)
                - packageManager: local "bun@1.2.0", anbase removes it
$ anbase upgrade --apply          # removes it
```

Had the project changed the value, the line is a conflict instead
(`! packageManager: local "bun@1.3.0", anbase removes it`), settled with
`--take apps/client/package.json:packageManager` (remove) or `--keep
apps/client/package.json:packageManager` (keep for good).
- `--apply` records the rendered module versions (see above); a dry run
  records nothing.
- `--answer <module>.<key>=<value>` is merged over that module's recorded
  answers for the render, and recorded in the manifest on `--apply`. Only
  applied modules accept one.
- The manifest records every applied module's answers, `{}` included, so
  only a manifest written by an older CLI (no `answers` entry) has a module
  that renders with guessed defaults: `upgrade` prints a `defaults` block
  naming each of its keys until it passes `--answer` once with `--apply`.
- `--adopt` of a file owned by such a module is refused (exit 1, the file
  would be the default render, not the project's): pass `--answer` for the
  owning module, or `--assume-defaults` to adopt the default render anyway.
- `--scope @new` migrates the project's npm scope: the render uses `@new`,
  and an owned file whose only difference from the render is the old scope
  is a `fast-forward`. `patched` files still naming the old scope are listed
  for renaming by hand. A scope token is `<scope>/` not preceded by a
  package-name character (`@t` matches `@t/db`, not `@at/db`). The new scope
  is recorded on `--apply`; an invalid one (not `^@[a-z0-9-~][a-z0-9-._~]*$`)
  exits 1 before anything renders.

### Answers a module added later

When a module starts recording an answer whose absence used to mean
something other than its new default, the answer declares the value older
projects had. A project whose manifest records that module below the
version that added the answer, and has no such answer recorded, renders
with the old value, not the default, so its output does not move.
`anbase upgrade` prints each one in a `recorded` block and `--apply`
records it; `--answer` for that key wins; `anbase add <module> --force`
fills it the same way. New projects (`init`, `add`) record the default.

```text
$ anbase upgrade
recorded Answers added since this project's module versions, kept at what it rendered with (--apply records them):
  cloudflare-workers.observability=false  recorded before cloudflare-workers 0.5.0; --answer cloudflare-workers.observability=<value> changes it
$ anbase upgrade --apply --answer cloudflare-workers.observability=true   # or opt in now
```

| Module | Answer | Value for a project recorded before | Since |
|---|---|---|---|
| `cloudflare-workers` | `observability` | `false`, what its deploys already sent | 0.5.0 |
| `backend-workers` | `buildOutdirPerEnvironment` | `false`, every environment's build in `<buildOutdir>` | 0.3.0 |
| `client` | `startScript` | `stock`, create-next-app's `next start` left as it was | 0.4.0 |
| `auth` | `signInEmailLimit` | `0`, no per-address limit on sign-in emails | 0.26.0 |
| `auth` | `emailRevokeSibling` | `off`, a used code or link leaves the others valid | 0.26.0 |
| `anbase` | `agentInstructions` | `claude-md`, the CLAUDE.md section it already had | 0.2.0 |
| `anbase` | `claudePlugin` | `false`, no `.claude/settings.json` | 0.2.0 |
| `anbase` | `mcpConfig` | `false`, no `.mcp.json` | 0.2.0 |

A manifest version that is not a version (hand-edited) gets no fill.

### Per-file format and layout

`anbase upgrade` picks each patched file's format from its name. When the
name is wrong for the file, name the format in `anbase.config.ts`. The same
entry sets the layout anbase writes the file in and where an upgrade puts
new keys; `upgrade.layout` and `upgrade.newKeys` set them for every file,
and a `files` entry wins field by field (inside `layout` too):

```ts
// anbase.config.ts
export default {
  modules: [],
  upgrade: {
    layout: { eol: "\r\n" },   // every key-format file anbase writes
    newKeys: "render",
    files: {
      "apps/backend/tsconfig.json": { format: "jsonc" },
      "legacy.json": { format: "text" },
      "apps/backend/wrangler.jsonc": { layout: { indent: "\t" } },
      ".env.example": { layout: { eol: "\r\n" } },
      "compose.yaml": { newKeys: "end" },
    },
  },
};
```

| Field | Type | Default | Effect |
|---|---|---|---|
| key | path from the project root, `/` separated; a leading `./` is dropped; no empty, `.` or `..` segment | - | the file it applies to: patched files, an owned key-format file's key-by-key retry, and every module write (`layout`) |
| `format` | `json`, `jsonc`, `env`, `yaml` or `text` | from the name | how the file is compared: `jsonc` for a `tsconfig.json` with comments (strict `json` by name, so it falls back to text), `text` to never edit its keys or lay it out |
| `layout.indent` | spaces or one tab | read from the file, else 2 spaces | indentation of the whole file (`json`, `jsonc`, `yaml`; `yaml` takes spaces only) |
| `layout.eol` | `"\n"` or `"\r\n"` | the file's own | line ending of the whole file (every key format) |
| `layout.lineWidth` | whole number, `0` = never fold | `0` | where YAML folds long values |
| `newKeys` | `render` or `end` | `render` | where an upgrade's key merge puts a key the template added: where the render has it among its siblings, or at the end of its object |

`upgrade` itself takes `files`, `layout` and `newKeys` (same types as
above; anything else exits 1: `anbase.config.ts: upgrade takes files,
layout, newKeys; unknown: <key>.`). A project-wide tab `indent` is not
applied to YAML files, which take spaces only; a tab in a YAML file's own
entry is refused (`upgrade.files["compose.yaml"].layout.indent must be
spaces for a YAML file, not a tab.`).

`layout` applies to every write anbase makes to the file: a module's write
in `anbase add` (and `--force`) and `anbase remove`, the render `anbase
upgrade` compares against, and the upgrade's key merge. A module that
rewrites or deletes its own generated file only while unedited (the
`github-actions` workflows, the `terraform` tree) compares it in that
layout, so a re-apply, a sibling change or `anbase remove` still updates
or deletes an unedited file; one written before the layout was set counts
as unedited too. So a project that
wants tabs in `wrangler.jsonc` gets them on the first `anbase add`, and the
next `anbase upgrade` reports the file `unchanged`. Each field set is
applied to the whole file; keys, values and key order stay. `json` and
`jsonc` only move each line's leading indentation, the inner lines of a
multi-line `/* */` comment included. YAML is written back whole by the
yaml library (see the gotcha below). `anbase add` also lays out a
`package.json` again after its own `bun add`/`bun remove`, which keep the
indentation but write LF line endings. A field
left out keeps what the module writes. `anbase init` runs before the
project has an `anbase.config.ts`, so its files use the modules' own
layout until the next write.

Adopting it in an existing project:

```sh
# add the upgrade.files entry to anbase.config.ts, then
anbase upgrade                  # owned files in the old layout: fast-forward (or merged)
anbase upgrade --apply
```

An owned file you have not edited is rewritten in the new layout. A patched
file (`package.json`, `.env.example`, `compose.yaml`) is rewritten the next
time anbase writes a key there.

Gotchas:

- With the `biome` module, biome formats the JSON and JSONC files it
  covers after `anbase add` and `anbase upgrade --apply`, and the upgrade
  formats its render with anbase's rendered `biome.json`, so biome's
  indentation wins over `layout.indent` for those files. `layout` decides
  for the files biome skips (`.env*`, YAML) and for every file in a project
  without biome.
- An owned file you edited, and whose layout you then change, is a line
  conflict on the next upgrade when the template also changed it, since
  every line moved: re-indent your copy to the new layout by hand first
  (or accept the markers and resolve them).
- A YAML `layout.indent` or `layout.lineWidth` re-serializes the whole
  file through the yaml library: comments stay but their spacing can
  change (`b: 1   # note` becomes `b: 1 # note`), hex escapes change case
  (`"\x1F"` becomes `"\x1f"`) and a folded (`>`) value is joined onto one
  line with `lineWidth: 0`. Set only `layout.eol` for a
  YAML file whose exact text matters.
- Content that does not parse as the file's format is written as the
  module produced it, with a warning: `<path> does not parse as json, so
  its configured layout was not applied.` A layout the format cannot take
  (a tab for YAML set in code) warns the same way: `<path>: its configured
  layout could not be applied to a yaml file (edit-failed; YAML takes a
  space indent only), so it was written as the module produced it.`

A malformed entry exits 1 before anything is written (in `anbase add`,
`anbase remove` and `anbase upgrade`), naming the valid values:
`anbase.config.ts: upgrade.files["tsconfig.json"].format must be one of
json, jsonc, env, yaml, text, not "toml".` An entry naming a file no
module renders is listed as a warning (`upgrade.files names files no module
renders, so they change nothing: <path>`). The file must still
default-export `modules` (an empty list when you register no module).

## Setting a project up

`bun run setup` (`anbase setup`) does everything between `bun install` and
`bun run dev`. It is a CLI command rather than a script written into the
project, so it reads the recorded modules and answers, follows the CLI's
prompts, `--json` and exit codes, and gets fixes with `@anbase/cli`. The
`anbase` module adds the root script and pins the CLI (since 0.3.0). It needs
`@anbase/cli` 0.47.0: `add`, and `upgrade` with `--no-bump` or a pin, leave the
script out with a warning while the project declares an older one.

1. Checks Docker and the Postgres port (its own running Postgres is fine), and
   warns when the web or API port is in use.
2. Reads `.env`, or starts one from `.env.example`. A value already there
   always stays; only a missing or empty one is filled. What Bun loads from
   `.env.local` is not copied. The file is written readable by you only, and
   setup warns when git does not ignore it.
3. Generates `BETTER_AUTH_SECRET`, and asks for the optional values of the
   modules the project has. Enter skips.
4. Checks each credential given with its provider. Refused stops the run
   before anything is written; unreachable offers another try or going on.
5. Starts Postgres, runs `db:generate` and `db:migrate`, and prints the
   addresses and the next command. A database on another machine is left alone.

| Module | Asked for | Checked by |
|---|---|---|
| `auth` with the `google` method | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | refreshing a token that does not exist at Google's token endpoint |
| `email` with `EMAIL_PROVIDER=cloudflare-binding` | `EMAIL_FROM_ADDRESS`, `EMAIL_FROM_NAME` | nothing: the Worker's binding holds the access |
| `email` | `EMAIL_FROM_ADDRESS`, `EMAIL_FROM_NAME`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_EMAIL_API_TOKEN` | Cloudflare's token verify endpoint, which does not say whether the token may send mail |

Without questions, pass open values with `--set` or the environment, and
secrets only through the environment (`--set` refuses them):

```sh
GOOGLE_CLIENT_SECRET=... bun run setup --set GOOGLE_CLIENT_ID=... --yes
```

Mail given here switches `EMAIL_PROVIDER` to `cloudflare` when it still has the
value `.env.example` gives; another value stays, with a warning. The database
commands run without the shell's own copy of any variable `.env` names, so an
exported `DATABASE_URL` is never migrated in its place.

Running it again is safe. It asks only for what is still empty, and
`db:generate` writes a migration for any schema change still pending.

## Presets

Data in `src/presets.ts` (`PRESET_IDS = ["empty", "api", "web", "full"]`):

- `empty` - `base`, `biome`. No `@anbase/*` packages.
- `api` - `base`, `biome`, `anbase`, `shared`, `db`, `backend`, `compose`,
  `turborepo`:
  an Elysia backend on `@anbase/elysia` + `@anbase/logger`, typed env config
  on `@anbase/env`, Drizzle db on `@anbase/db`, Postgres compose service.
- `web` - `base`, `biome`, `anbase`, `client`, `ui`, `query`, `forms`,
  `theme`, `i18n`, `turborepo`: a Next.js App Router client on `@anbase/next`, styled from
  `@anbase/ui`'s tokens with `@anbase/components`, data fetching through
  `@anbase/query`, forms through `@anbase/forms`, theme switching and en/ar
  i18n. No backend.
- `full` - `api` + `web` + `eden` + `auth`: the two joined by an Eden Treaty
  client typed off the backend's own routes, and Better Auth wired across
  both.

`turborepo` is in `api`, `web` and `full` so that `bun run dev` at the root
starts every app. The generated `README.md` lists the first steps for its
preset (install, `setup`, `check`, `dev`), the addresses the apps answer on and
the same setup by hand; it is written once, from the preset, so modules added
later do not change it.

`mobile` is not defined yet - it waits on the expo/nativewind modules.

## Built-in modules

`src/modules/<id>/index.ts`, registered in `src/discovery.ts`:

| id | What it lays down |
|---|---|
| `base` | Workspace floor: root package.json (`apps/*`+`packages/*`), tsconfig.base.json, .gitignore, .editorconfig, a README with the preset's first steps, root TS dev deps. Owns the local port layout (see "Local ports" below) |
| `biome` | biome.json in anbase's style + lint/format/check root scripts (`@biomejs/biome` pinned exactly at `2.5.14`, the version biome.json's `$schema` names; biome reports a `$schema` of another version as not matching the CLI), with `linter.rules.preset: "recommended"` (biome 2.5 deprecates `rules.recommended`). Since 0.3.0; a project created with 0.2.0 has `2.4.13`, and `anbase upgrade` lists the change to make by hand (`bun add -d --exact @biomejs/biome@2.5.14`, then `bunx biome migrate --write`). `files.includes` excludes `.anbase`: the stored base holds a copy of `biome.json`, and biome fails on a nested root config it can see. Since 0.4.0 it also excludes `**/*.svg`: biome 2.5 lints an SVG file as markup, and the untitled ones create-next-app ships failed `bun run check` |
| `anbase` | Consumer wiring: `@anbase/*` from npm, with no registry configuration (the `registry` answer's `verdaccio` writes a bunfig.toml `@anbase` scope for testing unpublished builds); a marked block in `AGENTS.md` it keeps current (the installed `@anbase/*` packages with their version-matched docs, the project's API, its own guidelines) with `@AGENTS.md` in `CLAUDE.md`; the `anbase-kit` Claude Code plugin enabled in `.claude/settings.json`, or the anbase MCP server in `.mcp.json`. See "Agent files" below |
| `shared` | `packages/shared`: typed env config via `@anbase/env`'s `loadEnv` + a domain-schema barrel; errors come straight from `@anbase/errors`. Exposes the seeded `config/app.ts` as `config.app` (see "Extension points") |
| `db` | `packages/db` on `@anbase/db`: lazy client (`createLazySingleton` + `createPostgresDb`) that logs Postgres NOTICEs through `@anbase/logger` at `db.noticeLogLevel` (default `debug`) instead of postgres.js's `console.log`, drizzle.config.ts, migration-only `db:*` scripts (no `db:push`) that run drizzle-kit through `bun --env-file=../../.env` so it sees the workspace-root `.env`. `observes: ["compose", "biome"]` - when compose is present it contributes the postgres service and the backend's `DATABASE_URL`/`depends_on`; when biome is present, in either apply order, it adds `!packages/db/drizzle` to `files.includes`, so drizzle-kit's generated meta JSON doesn't fail `bun run lint` after the first `db:generate`. Also observes `backend-workers`: with it applied, `packages/db` opens one connection per Worker request - `database = createRequestScopedPostgresDb({ fallback })` plus a generated `runWithDatabase(fn, binding?)` layered into the Worker's `around`, through the Hyperdrive binding when `hyperdriveIds` names one, else straight to `DATABASE_URL`, with `{ max: 5, fetch_types: false }` and no `end()`. With an id set, `.env.example` gets `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_` plus the binding name, set to `${DATABASE_URL}`, which `wrangler dev` reads. Without `hyperdriveIds` it warns that each Worker request opens a direct Postgres connection. The client files switch only while still as generated. `db.appRole` (default off) adds a least-privilege runtime role: a custom grant migration through the project's own `db:generate --custom`, a delta migration on each later change, grant tests, and with compose a local `LOGIN` for the role (see "Least-privilege app role"). `db.appendOnlyTables` (default empty) makes listed tables append-only through a custom migration (see "Append-only tables"). Both barrels re-export the seeded `src/app.ts` and `src/schemas/app.ts` (see "Extension points") |
| `backend` | `apps/backend` on `@anbase/elysia`'s request-id/error/access-log plugins with an injected `@anbase/logger`; exports `App`; serves on `config.server.port`. `dev` is `bun --env-file=../../.env --watch src/index.ts` (Bun loads only the cwd's `.env` and turbo loads none, so without it the backend runs on placeholder config). `Dockerfile.dev` copies every workspace manifest plus `bunfig.toml` with `COPY --parents` before a frozen install, rewrites local-Verdaccio URLs in `bunfig.toml` and `bun.lock` (present only with `anbase.registry=verdaccio`; the lockfile then holds full tarball URLs) to `host.docker.internal`, and runs from `apps/backend`; its `oven/bun` tag and base's `packageManager` share one `BUN_VERSION` (`src/modules/toolchain.ts`), since an image older than the host Bun cannot parse the lockfile it wrote; `Dockerfile.dev.dockerignore` keeps `node_modules` and `.env` out of the image. `observes: ["backend-workers"]` - with it applied, the plugin chain moves into `src/app.ts` (`build(server)`), which both the Bun entry and the Worker entry use, so the two cannot drift; removing `backend-workers` restores the inline entry only while both files are still as generated (otherwise it warns and leaves them). The routes barrel mounts the seeded `src/routes/app.ts` (see "Extension points") and answers `GET <healthPath>` (default `/healthz`) with `{ "status": "ok" }`, a path the access log skips along with `logSkipPaths` (see "Health route") |
| `compose` | Root compose.yaml: the backend service built from `apps/backend/Dockerfile.dev` (with `build.extra_hosts: host.docker.internal:host-gateway`, so with `anbase.registry=verdaccio` Linux Engine reaches the local registry during the build too), plus `volumes/` in .gitignore. Every published port is `<bindAddress>:<host>:<container>` (default `127.0.0.1`); the backend's host port and `PORT` are the `api` slot. Datastore services belong to the modules that own them, not here |
| `client` | `apps/client` from `create-next-app` (TS, Tailwind v4, App Router, src dir, React Compiler, no git, no AGENTS.md) with next.config.ts through `@anbase/next`'s `withPreset`; drops the generator's local `typescript` pin, and `typecheck` runs `next typegen` first because the generated layout is typed with Next's `LayoutProps`. Since 0.3.3 it also drops the generator's `packageManager`: create-next-app writes the Bun that ran it (under `bunx` a stale one), and Corepack reads the nearest declaration, so base's root `packageManager` is the only one. Since 0.5.0 it keeps the `turbopack.rules` entry for `@tailwindcss/turbopack` that create-next-app writes to next.config.ts when the app uses that loader; without it Tailwind is not compiled. `dev`/`build` become `bun --env-file=../../.env next dev` / `bun --env-file=../../.env next build`, with `-p` set to the web port on `dev` (see "Local ports") because loading the root `.env` exposes the backend's `PORT`, which `next dev` would otherwise bind (only while they are absent or still create-next-app's stock commands, or 0.3.0's portless `dev`; since module 0.3.2 an absent script counts as anbase's, so `upgrade`'s render always carries `dev`/`build` and can move their port; since 0.4.1 anbase's own past render at the web port the project's files were last recorded with also counts as ours, so a web port change alone also moves `dev`): Next reads `.env*` only from `apps/client` and turbo loads none, so the root `.env`'s `NEXT_PUBLIC_*` values would otherwise never be inlined. Since 0.4.0 `start` follows the `startScript` answer (see "Client start script"). `observes: ["biome"]` - turns on `css.parser.tailwindDirectives` in either apply order. `ClientAnswers.sameOriginApiProxy?: boolean` (default `false`) opts a co-deployed web app into a `rewrites()` proxy of `/api/:path*` to `NEXT_PUBLIC_API_URL` - same-origin from the browser's perspective, no CORS preflight on normal fetches, and the seam `auth`'s OAuth redirect fix (below) depends on |
| `ui` | `@anbase/ui` tokens + `@anbase/components` (with their `lucide-react`/`radix-ui` peers). Replaces the generated stylesheet with one that imports `tokens.css`, declares the class-based `dark` variant, and `@source`s the component dist under both a per-member and a workspace-root path so Tailwind scans it regardless of the active bun linker layout. Writes no shadcn `components.json` - `@anbase/components` is the kit (its exports are also listed in the `@anbase` shadcn registry, see "Component registry") |
| `query` | `@anbase/query` + its `@tanstack/react-query` peer, a `QueryProvider` over `getQueryClient()`, wired into `app/layout.tsx` |
| `forms` | `@anbase/forms` (`useZodForm` + the `Form*` set) plus `zod` for the app's own schemas, registered with Tailwind's class scanner |
| `theme` | `next-themes` on the class strategy `tokens.css` switches on, plus `suppressHydrationWarning` on `<html>` |
| `i18n` | `next-intl` with en/ar bundles, cookie-then-`Accept-Language` locale detection, RTL `dir` on `<html>`, the plugin wrapped around `withPreset` |
| `eden` | `@elysiajs/eden` + a workspace dep on the backend, a `treaty<App>` client, and the `exports` entry the backend package needs to be importable. Reads the backend's real `package.json` `name` rather than assuming `<scope>/backend` - works on a retrofit whose backend package isn't named `backend`, as long as it lives at `apps/backend` |
| `auth` | Better Auth: a drizzle-backed instance in the backend - `drizzleAdapter(database.db, ...)`, the drizzle instance itself, since the adapter finds tables on its `_.fullSchema` and the `{ db, queryClient }` wrapper returns 500 `SCHEMA_MISMATCH` on every request - (email/password, `emailOTP`/`magicLink` plugins, Google `socialProviders` gated on non-empty `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`), an `/api/auth/*` route mounted on the routes barrel that answers credentialed CORS for that mount only (since 0.15.0; `@elysiajs/cors` answered every route's `OPTIONS`), a React client with the matching `emailOTPClient`/`magicLinkClient` plugins, a library-agnostic `AuthPort` adapter (`apps/client/src/lib/auth-port.ts`, on `@anbase/auth-ui`) wired into `app/layout.tsx`, and the drizzle schema generated by better-auth's own `auth` CLI into `packages/db`, rewritten as the project's biome formats it (also after `anbase upgrade --apply` regenerates it), so `bun run lint` passes without a `lint:fix`. OTP/magic-link delivery routes through a small wholly-owned `apps/backend/src/lib/auth-email.ts` - real (`@anbase/email`) once the `email` module is present (`observes: ["email"]`, either apply order), otherwise a stub that logs `{ subject, transport: "none" }` through `@anbase/logger` (never the recipient address), never silently dropped; rendered messages (the combined sign-in message, invitations) go through `deliverAuthEmail(kind, to, message)`, whose stub logs `{ kind, transport: "none" }` with `kind` one of `AUTH_EMAIL_KINDS` (`sign-in`, `invitation`). better-auth always generates the nullable `account.password` core column (renamable via `account.fields`, not removable). With `emailCode` on and `password` off, the generated config sets `disabledPaths` for `emailOTP`'s `/email-otp/request-password-reset`, `/forget-password/email-otp` and `/email-otp/reset-password`, which otherwise store a password hash without checking `emailAndPassword.enabled` (better-auth 1.7.5), so the column stays null. Reads the sibling `client` module's `sameOriginApiProxy` answer straight off the manifest (`client` is a hard `requires`, so it's always already recorded) - when on and `emailLink` or `google` is enabled, publishes sent links on the web origin (see "Published auth links" below) so neither an emailed link nor the OAuth redirect shows `/api`. A `methods` answer (`AUTH_METHODS`: any of `password`, `emailCode`, `emailLink`, `google`; all by default, empty or unknown values rejected) limits what is generated - `emailAndPassword.enabled`, the OTP/magic-link plugins (server and client), the Google block and its env vars - and a left-out method gets no `AuthPort` group at all, so its screens render nothing. The module also writes `apps/client/src/lib/auth-config.ts` (`resolveAuthConfig({ redirect: { isSafe: isSafeRedirectTarget } })` from `@anbase/auth-ui`/`@anbase/next`), which the provider bridge supplies next to the port - the place a project sets screen copy (`messages`, e.g. `AUTH_MESSAGES_AR`), `errorMessage`, the redirect fallback/param and `emailCode.length`. Set it from the terminal with `--answer auth.methods=emailCode,emailLink`. better-auth installs at `^1.7.7`; `@better-auth/api-key`, `@better-auth/mcp`, `@better-auth/oauth-provider`, `@better-auth/cimd` and `@better-auth/passkey` install at exactly the better-auth version the workspace already resolves while it is inside the range each was evaluated for (else that range, with a warning), and the apply warns, naming the `bun add`, when one still differs. `auth.organizations=true` (default `false`) adds better-auth's organization plugin in a generated `apps/backend/src/lib/auth-organization.ts` that `auth.ts` spreads into `plugins`: ordered `auth.roles` (default `owner,admin,member`, highest first) as an `as const` `ORGANIZATION_ROLES` whose first role is the creator role (`auth.creatorRole` may only name it), hooks refusing any other role, a role-rank guard on `/organization/invite-member` (including `resend`), `/organization/update-member-role`, `/organization/remove-member` and `/organization/cancel-invitation` refusing a caller who invites or sets a role above their own, changes or removes a member or cancels an invitation ranked above them, or whose organization or membership cannot be resolved (better-auth guards only its creator role; equal rank is allowed), `auth.membershipLimit` (100), emailed `auth.invitations` (default `true`, `auth.invitationExpiresInSeconds` 172800, verified email required to answer) linking to a `<publishedPrefix>/invitation?id=` page on the web origin (a `SENT_LINKS.invitation` page entry carrying its `query`; `WEB_APP_URL` required in production), `auth.personalOrgOnSignUp` (default `false`), an `organizationGuard` (`apps/backend/src/lib/organization-guard.ts`, `@anbase/auth`'s `createMembershipGuard`: 404 for a non-member, 403 below a role, re-read every request), `organizationClient()` in the client and an `organization` group in the `AuthPort` (`useActiveOrganization` in `@anbase/auth-ui`). On a disk apply, and on `anbase upgrade --apply` through the module's upgrade hook, it regenerates the auth schema, runs `db:generate` once for the new tables and adds a custom migration with a unique `(organization_id, user_id)` index on `member` (under the configured table and column names). `auth.apiKeys=true` (default `false`) adds `@better-auth/api-key` (backend and client) in a generated `apps/backend/src/lib/auth-api-keys.ts` (`apiKeyPlugins`): keys from `@anbase/auth`'s `createApiKeyFormat` (`auth.apiKeyPrefix`, default the app name plus `_`; a CRC32 checksum refuses typos before a lookup), SHA-256-hashed at rest, always expiring (`auth.apiKeyMaxExpiryDays`, default 365, is both the default and the cap, and an update may not remove it), scopes limited to `auth.apiKeyScopes` (default none) with `auth.apiKeyDefaultScopes` (default none) on keys made without naming scopes, as browser-made keys are; user-owned plus organization-owned with `auth.apiKeyOrgScoped` (default follows `auth.organizations`); `enableSessionForAPIKeys: false`; better-auth's per-key rate limit off. `apps/backend/src/lib/api-key-verifier.ts` exports `createApiKeyVerifierAdapter(logger)`, an `ApiKeyVerifierPort` (`@anbase/auth`) that reads keys through better-auth's adapter and writes a key's last use at most once per `auth.apiKeyLastUsedThrottleSeconds` (default 300); pair it with `bearerToken(request)`. Run `bun run db:generate` and `bun run db:migrate` for the `apikey` table. Since 0.11.0: `auth.rolePermissionSets` picks better-auth's permission set per role (default by rank); `auth.organizationLimit` (default 0, no limit); with `auth.personalOrgOnSignUp`, a `personalOwnerId` marker column, a repair on every sign-in, deletion with the user, and `auth.personalOrgProtection` (default `true`) refusing invites, deletion and leaving; `auth.apiKeyOrgBinding` (`organization` or `member`) and an `api-key-binding` plugin storing each key's `userId`/`organizationId` with `ON DELETE CASCADE`, while the verifier refuses keys whose owner is gone; a wholly generated `apps/backend/src/lib/organization-audit.ts` that, with the `audit` module (`observes: ["email", "audit"]`, either apply order), writes one audit row per organization change; and `apps/backend/src/lib/auth-security.ts` (spread into `betterAuth`) with hashed OTP codes and magic-link tokens (`auth.tokenStorage`, `auth.otpStorage`), better-auth's rate limiter always on in a `rateLimit` table (`auth.rateLimit`, `auth.rateLimitStorage`, `auth.rateLimitWindowSeconds`, `auth.rateLimitMax`; a project recorded before 0.11.0 keeps `production`/`memory`), cookie attributes (`auth.secureCookies`, `auth.cookieSameSite` (no `strict` with `google`), `AUTH_COOKIE_DOMAIN`), per-path limits (`auth.rateLimitRules`) and the client address (`auth.ipAddressHeaders`, `auth.trustedProxies`), every password route in `disabledPaths` when `password` is left out, and a published magic link's `errorCallbackURL` on the web error page. `auth.emailDelivery=combined` (default `separate`) sends one message with a code and a sign-in button from one magic-link request (`apps/backend/src/lib/auth-sign-in-email.ts`, `@anbase/email`'s `signInEmailTemplate`); `auth.emailLinkMode=confirm` (default for new projects; `direct` for one recorded before auth 0.12.0) puts a Continue page in front of the published link so a mail scanner cannot spend it (a `magicLinkConfirm` form entry in `SENT_LINKS`); `auth.emailExpiresInSeconds` (300) and `auth.emailCodeInSubject` (false), `auth.emailLocale` (`en`; `ar` for an Arabic, right-to-left message). Switching either answer back through `anbase upgrade --apply` deletes the files it no longer generates while unedited. The `AuthPort` always has `session.signOut`; `auth-config.ts` exports `authConfigFor(locale)`, and with `i18n` applied (either order) the layout passes next-intl's locale to the provider, so the generated invitation, error and sign-in-link pages follow `ar`/`en` and read `appearance.elements` classes. Since 0.13.0: `auth.modelNames`, `auth.fieldNames` and `auth.tableNamePrefix` (default empty: better-auth's own names) name every auth table and column, and `auth.additionalFields` adds typed columns (`input: false` unless `:input`), through better-auth's own `modelName`/`fields`/`additionalFields` options; a rename, or a removed or retyped extra column, of a table drizzle-kit has already migrated is refused. The invitation email is a generated `apps/backend/src/lib/auth-invitation-email.ts` (copy per `auth.emailLocale`, the organization noun from `auth.modelNames`, `{organization}`/`{inviter}`/`{role}` placeholders) rendered by `@anbase/email`'s `defineEmailTemplate`. Since 0.14.0: `auth.mcpOAuth` (default `false`; needs `client.sameOriginApiProxy`) makes the app an OAuth 2.1 authorization server for MCP clients on `@better-auth/mcp` and `@better-auth/oauth-provider` (pinned `1.7.7`): RFC 8414 metadata at `/.well-known/oauth-authorization-server<prefix>` on the web origin, every endpoint published under `<prefix>` through `SENT_LINKS` (no `/api` in any URL), dynamic registration (`auth.mcpClientRegistration`, rate limited), PKCE S256 only, `<prefix>/oauth/continue` and `<prefix>/oauth/consent` pages, and `apps/backend/src/lib/mcp-guard.ts` (`@anbase/auth`'s `createProtectedResourceGuard`) with the RFC 9728 resource metadata route. Since 0.15.0: `auth.signUp` (`open` default, `invite`, `closed`) refuses user creation by any method, and outside any endpoint, through one database hook in the anbase-owned `apps/backend/src/lib/auth-sign-up.ts`, admitting only an admin's `/admin/create-user`, code inside `asTrustedServer` (`auth-server-trust.ts`), a pending invitation or `allowSignUp`; under `invite` and `closed` self-service password sign-up is off (`emailAndPassword.disableSignUp`), and `invite` with `password` as the only method is refused; `auth.admin` (default `false`) adds better-auth's `admin()` plugin (`auth-admin.ts`), `adminClient()`, `admin-guard.ts` (`adminGuard(headers)`: 401/403) and a `bun run auth:make-admin <email>` script; project-owned extension files (`auth.extensionFile`, default `auth-app`, and `auth.clientExtensionFile`, default `auth-client-app`, seeded once) whose `plugins` are spread last on both sides and whose `organizationHooks`, `rolePermissions` and `allowSignUp` the generated organization and sign-up code read, typed by the generated `auth-extension.ts`/`auth-client-extension.ts`; the sent-link forwarder follows `auth.sentLinkTransport` (`node-http`, keeping a navigation's `sec-fetch-mode` on Node; `fetch` by default with `cloudflare-workers`; `service-binding` over `cloudflare-workers.apiBinding`); and every generated plugin list is a tuple, so the inferred session keeps every plugin's fields. Since 0.16.0: `auth.passkey` (default `false`) adds `@better-auth/passkey` (pinned `1.7.7`) in the anbase-owned `apps/backend/src/lib/auth-passkey.ts` (relying party from `TRUSTED_ORIGINS` or `AUTH_PASSKEY_RP_ID`, never the request; registration only for a signed-in user, with a verified email unless `auth.passkeyRequireVerifiedEmail=false`; `auth.passkeyRpName`, `auth.passkeyUserVerification` (`preferred`), `auth.passkeyAttachment` (`any`)), `passkeyClient()` and a `passkey` group in the `AuthPort`. Since 0.17.0: `auth.ts` passes `transaction: true` to the drizzle adapter, so `adapter.transaction` (personal organizations, and better-auth's own sign-up, account linking and invitation acceptance) is a real Postgres transaction; `auth.organizationNameMaxLength` (default `100`, the invitation email's limit) refuses a longer organization name at create and update with the code `ORGANIZATION_NAME_TOO_LONG`; a legacy personal organization is adopted in one transaction that, with `auth.personalOrgProtection`, also cancels its pending invitations; `auth.codeLength` (default `6`) sets the server's `otpLength` and the client's `emailCode.length` together; `auth.mcpCorsOrigins` (default empty) and `auth.mcpCorsEndpoints`/`mcpCorsHeaders`/`mcpCorsMaxAgeSeconds` answer browser-based MCP clients' CORS on the published OAuth endpoints; and the framing warnings fire only when `next.config.ts` has no `withPreset(` call outside a comment, turns framing off, passes its own `framing` settings (asking to check they cover the prefix), or the installed `@anbase/next` predates frame headers (0.6.0); a re-apply that changes `auth.codeLength` warns with the exact line to set in each file it left alone. Since 0.18.0: `auth.rateLimitScaleEnv` (default empty: off) names a variable `auth-security.ts` reads at startup, a whole number from 1 to `auth.rateLimitScaleMax` (default `1000`) that multiplies `auth.rateLimitMax` and every `auth.rateLimitRules` max in that environment and never a window, so a staging load test can raise every limit while production, with the variable unset, keeps the answers' numbers exactly. Since 0.19.0: `auth.emailDarkMode` (default `true`) carries both the sign-in message (with `combined`) and the invitation email's `prefers-color-scheme` dark palette next to the light one; `false` writes `colorSchemes: ["light"]` into both templates, and `true` writes no `colorSchemes` option at all, matching every file auth wrote before this answer existed. Since 0.21.0: `auth.rolePermissions` (default empty) gives a role its own better-auth permissions, `<role>=<resource>:<action>` joined with `+` (`editor=organization:update+invitation:create+member:create+ac:read`), written as `defaultAc.newRole({ ... })` in `ROLE_PERMISSIONS` in place of its `rolePermissionSets` set; every resource and action is checked against better-auth's organization statement, a role may not be in both answers, and a role may not hold a permission a role above it lacks ("Giving a role its own permissions"). Since 0.23.0: `auth.organizationNounAr` (default `مؤسسة`) names the Arabic word for an organization in the invitation email's `emailLocale=ar` copy - the English copy already follows `auth.modelNames.organization` automatically, but a renamed English model has no mechanical Arabic translation, so this is its own answer. Since 0.24.0: `auth.modelNames` and `auth.fieldNames` also name the MCP OAuth tables (`oauthClient`, `oauthResource`, `oauthClientResource`, `oauthRefreshToken`, `oauthAccessToken`, `oauthConsent`, `oauthClientAssertion`, and the `jwt` plugin's `jwks`), through the plugins' own `schema` options in `auth-mcp.ts`; `auth.tableNamePrefix` leaves those models unprefixed, so a project that set it keeps its migrated OAuth tables; and with `auth.mcpOAuth` and `auth.apiKeys` both on, `apps/backend/src/lib/mcp-auth.ts` exports `createMcpAuth({ apiKeys })`, one check for an MCP endpoint that takes an OAuth access token or an API key, picked by the token's shape (the key format's prefix and checksum, else the OAuth guard), with one principal shape and an RFC 9728 challenge on every refusal ("One MCP endpoint for OAuth tokens and API keys"). Since 0.25.0: `auth.emailTextLink` and `auth.emailTextCode` (default empty: `@anbase/email`'s own `{label}: {href}` and `{label}\n{code}`) set the plain-text part's wording for the button and the code in the sign-in (with `combined`) and invitation emails, in the `auth.emailLocale` language, `\n` in the answer being a line break; empty writes no `text` option, as before. Since 0.26.0: `auth.signInEmailLimit` (default `5`, `0` off) and `auth.signInEmailWindowSeconds` (default `3600`) cap the requests for a sign-in, verification, reset or email-change code or link one address may make per window, whoever asks, through a generated `apps/backend/src/lib/auth-email-limit.ts` plugin that `auth.ts` spreads (`authEmailLimitPlugins`, a better-auth `hooks.before` on the routes that create one, so a refused request answers `429` `EMAIL_SEND_LIMIT` with `Retry-After` before any code is created and the address's earlier code or link stays valid; counts in memory, or through the `rate-limit` module's `rateLimiter` when it is applied, `observes: ["rate-limit"]`); `auth.emailRevokeSibling` (`all`, `code`, `off`; derived default `all` with a Continue page in front of emailed links, else `code`) writes `apps/backend/src/lib/auth-sign-in-secrets.ts`, whose plugin deletes an address's other sign-in codes and links once one signs in (the derived default is resolved again when `client` is re-applied); `auth.backgroundTasks` (default `false`) hands better-auth's deferred work to the backend Worker request's `waitUntil` (on Bun, the process); a project recorded before 0.26.0 keeps the limit and the revocation off. Since 0.27.0: `auth.mcpClientMetadataDocuments` (default `false`) lets an MCP client use an https URL as its client id, resolved by `@better-auth/cimd` (installed in `apps/backend` in lockstep with better-auth) through its node transport, which resolves the host once, refuses any non-public answer, connects to the checked address and follows no redirect; the auth extension file can pass any `@better-auth/cimd` option (`clientMetadataDocuments`), the transport included. It is refused beside `backend-workers` (a Worker cannot pin an address; auth now observes `backend-workers` for that check alone) and beside `auth.mcpRedirectOrigins` (these clients name their own redirect URIs) - see the `anbase-auth` skill's "Client ID metadata documents". With `i18n`, `anbase upgrade --apply` now adds `locale={locale}` to the `<AuthPortProvider>` an existing root layout already has (never wrapping one), through the module's upgrade hook, since the render never sees the layout. Since 0.27.1: the schema is generated with the `auth` CLI at the better-auth version `apps/backend` has (the module's better-auth range when none is installed), and `auth-mcp.ts` wraps `mcp()` in `deferringResourceSeed`, so turning on `auth.mcpOAuth` before the schema declares the OAuth tables generates them instead of failing with `The model "oauthResource" was not found in the schema object` (the `anbase-auth` skill's MCP OAuth gotchas). See the `anbase-auth` skill's "Passkey sign-in (auth.passkey)", "Who may sign up, admins, and your own auth code", "Applying and changing organizations and API keys", "Token storage, rate limits and cookies in the auth module", "Naming the auth tables and columns" and "Letting MCP clients sign in with OAuth (auth.mcpOAuth)" |
| `cache` | `@anbase/cache`'s Redis adapter behind `apps/backend/src/lib/cache.ts`, reading `REDIS_URL` through its own `loadEnv` rather than the shared config package. `observes: ["compose"]` - contributes the redis service and the backend's `REDIS_URL`/`depends_on` when compose is present, in either order |
| `storage` | `@anbase/storage`'s `s3CompatibleStore` (AWS/R2/MinIO/Tigris). Runs on Bun's built-in S3 client, so **no AWS SDK is installed**. `observes: ["backend-workers"]` - with it applied (and `storage.ts` still as generated), `apps/backend/src/lib/storage.ts` is built on `createRequestScopedStore({ fallback: s3Store })`: a generated `runWithBucket(fn, bucket)` scopes an `r2BindingStore` over the Worker's R2 binding (in `r2Jurisdiction` when set). The S3 store is built on first use (`createLazyStore`, or the scoped store's fallback with `backend-workers`), so importing `storage.ts` (tests, scripts, tools) needs no `S3_*` values. With `storage.checkAtStartup` (default `true`) the Bun entry, `apps/backend/src/index.ts`, imports the generated `assertStorageConfigured()` and calls it inside `if (import.meta.main)` before `serve`, so the server still fails at startup on a missing value while an import of the entry does not; `false` leaves the entry without it. The entry is rewritten only while still as generated (in either shape, with or without `backend-workers`); an edited one is left alone with a warning naming the import and call to add, or, after `anbase remove storage` or `checkAtStartup=false`, to remove; an edited entry that already matches gets no warning. The check is only written while `storage.ts` exports `assertStorageConfigured` (a 0.2.0 file does not until `anbase upgrade storage --apply`). With no `r2Buckets` the Worker has no store and the module warns. `storage.directUploads` (default `false`) adds `uploads()`, presigned PUTs and multipart uploads straight to the bucket, whose CORS rule the `terraform` module's `r2Cors` answers own; see "Direct uploads" below |
| `email` | `apps/backend/src/lib/email.ts` over `@anbase/email`'s `createEmailPort`, defaulting to the logging adapter so a fresh project delivers nothing until a provider is chosen. `EMAIL_PROVIDER` picks `logging`, `cloudflare` (REST, `EMAIL_TIMEOUT_MS`) or, with `backend-workers` and `sendEmailBinding`, `cloudflare-binding`, and requires only that provider's variables, so a half-configured provider fails at startup. `observes: ["backend-workers"]`: with a `sendEmailBinding` answer it contributes a `send_email` binding to `wrangler.jsonc` and a per-request `runWithEmailBinding` layer to the Worker's `around` chain, in either apply order. Seeds `apps/backend/src/lib/email-app.ts` (`extensionFile`), whose hooks, overrides, plugins and own adapters `email.ts` reads. See "Email" below |
| `posthog` | `posthog-js` started from `apps/client/src/instrumentation-client.ts` (before the app is interactive, so short visits are recorded) through a generated `src/lib/posthog-client.ts`, plus a provider in the client layout that only provides the React context; `observes: ["backend"]` so the `posthog-node` half appears if a backend is added later. The server client returns `null` while unconfigured - analytics never fails a request. Answers `initLocation`, `region`, `apiHost`, `uiHost`, `defaults`, `personProfiles`: see "PostHog" below |
| `stripe` | A lazy Stripe client + a webhook route at `/api/webhooks/stripe` (built from `WEBHOOKS_MOUNT` in `src/modules/paths.ts`), mounted on the routes barrel like `auth`. Verifies with `constructEventAsync` - **never** the sync `constructEvent`: Stripe's `package.json` `exports` map sends Bun to a worker build whose `computeHMACSignature()` throws `CryptoProviderOnlySupportsAsyncError` (`stripe-node/src/crypto/SubtleCryptoProvider.ts`). Installs `@stripe/stripe-js` into `apps/client` only when that workspace exists. `conflicts: ["polar"]` |
| `polar` | A lazy Polar client + a webhook route at `/api/webhooks/polar` (`WEBHOOKS_MOUNT`), same routes-barrel mount. Verifies with `validateEvent` from `@polar-sh/sdk/webhooks` directly - **no `@polar-sh/elysia`**: Polar cut over every webhook secret issued from 8 September 2026 onward to the Standard Webhooks spec (`polar.sh/docs/integrate/webhooks/endpoints`), and `@polar-sh/elysia@0.5.6`'s own pinned `@polar-sh/sdk@^0.47.0` predates that scheme - it would silently fail to verify a secret Polar issues today. The stable `@polar-sh/sdk` (`0.49.0`+) already verifies Standard Webhooks via its `standardwebhooks` dependency, so nothing extra installs. `conflicts: ["stripe"]` |
| `turborepo` | `turbo.json` (`https://turborepo.dev/schema.json` - the `.com` host now redirects) plus root build/dev/typecheck/test scripts. Biome's own root scripts stay untouched, except that since 0.4.0 a generated `check` also runs the typecheck (`bun run lint && bun run typecheck`); without turborepo it only lints. Observes every loaded module that declares the variables its generated code reads (`taskEnv`: built-in `db`, `auth`, `storage`, `stripe`, `polar`, `audit`, and any module registered in `anbase.config.ts`) and declares them on the tasks that need them, in either apply order, so turbo's strict env mode passes them through; the project adds its own with `globalEnv`, `env` and `passThroughEnv` (see "Turborepo task env" below). In a `turbo.json` the project already has, only anbase's managed entries change (`envMode`, `globalEnv`, `globalPassThroughEnv`, and each existing task's `env`, `passThroughEnv` and `inputs`): it never adds a task, a task's `dependsOn`/`outputs`/`cache`/`persistent`, or `$schema`, which are written only when the module creates the file. Answers: `envMode`, `globalEnv`, `globalPassThroughEnv`, `env`, `passThroughEnv`, `omitEnv`, `credentialEnv`, `taskEnv`, `envInputs`, `envInputTasks` |
| `cloudflare-workers` | Deploys `apps/client` to Cloudflare Workers through `@opennextjs/cloudflare` (`requires: ["client"]`, not in any preset). Writes `wrangler.jsonc` and `open-next.config.ts` from the package's own shipped `templates/` (worker named `<app>-client`, `compatibility_date` from the installed `workerd`), the `preview` (`opennextjs-cloudflare preview --port <preview port>`, forwarded to `wrangler dev`) and `cf-typegen` scripts plus `deploy`/`upload`, the `initOpenNextCloudflareForDev()` hook appended to `next.config.ts`, `public/_headers` static-asset caching, `.dev.vars`, and the client `.gitignore` entries. `observes: ["biome"]`: with `biome` applied, in either order, it adds `!apps/client/<workerTypesPath>` (default `!apps/client/cloudflare-env.d.ts`) to `files.includes`, since the runtime types `cf-typegen` writes there fail biome's `noExplicitAny` and `bun run lint` (since 0.7.1: in a project created before, `anbase upgrade` lists the line to add by hand, or merges it into a managed project's `biome.json`). **Never runs `opennextjs-cloudflare migrate`**: its wrangler step always tries to create a live R2 bucket on the logged-in Cloudflare account and otherwise opens an interactive `wrangler login`, with no flag to skip either. So the R2 incremental cache is left off, the same config `migrate` writes when the bucket step fails; enable it once the project creates the bucket itself. Fails loudly if the template's shape changes rather than shipping an R2 binding with no bucket. OpenNext supports `next` at `>=15.5.24 <16` or `>=16.3.3`; the module warns outside that. Cloudflare now points new apps at vinext, which is still beta - out of scope until 1.0. Answers: `deployScripts` (default `true`; `false` writes a `build:worker` script instead of `deploy`/`upload`, for Workers owned by IaC) and `images` (default `true`; `false` drops the `IMAGES` binding, since Cloudflare Images is billed, and OpenNext then serves the original image), e.g. `--answer cloudflare-workers.deployScripts=false`. `workerTypesPath` (default `cloudflare-env.d.ts`, OpenNext's own name; a path relative to `apps/client` ending in `.d.ts`, with no `.` or `..` segment) is where `cf-typegen` writes the `CloudflareEnv` types (`mkdir -p` first for a nested path) and what the biome entry names; a re-apply rewrites a `cf-typegen` still as generated and moves the biome entry. A path inside a dot directory such as `.wrangler` is not read by TypeScript's `**/*.ts` include: add it to `apps/client/tsconfig.json`'s `include`. Also takes the Workers answers (`workerName`, default `<app>-client`; `environments`; `workersDev`/`previewUrls`, unset by default so wrangler decides; `compatibilityDate`; `topLevelRelease`, default `false`) - see "Workers answers" below. The template's `WORKER_SELF_REFERENCE` service follows `workerName`, and each environment's points at `<name>-<env>`. `deploy`/`upload` pass `--experimental-provision=false` through to wrangler (OpenNext forwards flags it does not know), so a deploy creates no resource; 0.3.0's unedited `deploy`/`upload` scripts are updated on re-apply. With `environments` the release scripts split per environment (`deploy:<env>` = `opennextjs-cloudflare build --env <env> && opennextjs-cloudflare deploy --env <env> --experimental-provision=false`, same for `upload` and `build:worker`) and the bare ones fail unless `topLevelRelease` keeps them releasing the top-level Worker - see "Per-environment release scripts" below. Writes `observability` (Workers Logs) at the end of `wrangler.jsonc` (through the same key editor, so the template's comments stay): on for a new project, and kept off for a project recorded before 0.5.0 until it opts in - see "Workers Logs" below. `services` (default none) adds service bindings after the template's `WORKER_SELF_REFERENCE`, and `apiBinding` (default none) writes `apps/client/src/lib/api-fetch.ts`, a server-side `fetch` for the API over that binding - see "Service bindings between Workers" below |
| `backend-workers` | Deploys `apps/backend` to Cloudflare Workers (`requires: ["backend"]`, not in any preset). Writes `src/worker.ts` once (`createElysiaApp("cloudflare-worker", build, { around })`; the project's own file after that). Whenever it or a contributing module (`db`, `storage`, `email`) is applied or removed it regenerates `src/lib/bindings.ts` whole (the `WorkerBindings` type and the `around` chain via `composeWorkerArounds`) and writes its managed keys into `wrangler.jsonc`: `$schema`, `name`, `main`, `compatibility_date`, `compatibility_flags` (only `nodejs_compat` is anbase's; the project's own flags stay), `workers_dev`, `preview_urls`, `observability`, `hyperdrive` (only the entry named by `db.hyperdriveBinding`), `r2_buckets` (only the entry named by `storage.r2Binding`), `services`, `send_email` (only the entry named by `email.sendEmailBinding`; in these three, entries under any other name are the project's and kept), `durable_objects.bindings` (only the entries `durableObjects` names), `migrations` (one appended per declared class no migration creates yet; every existing entry is kept as it is), `containers` (only the entries for classes `containers` names), those binding fields in each listed `env` block, and `observability` in an `env` block only while an answer overrides that environment (otherwise the project's block there is kept). Every other key (`routes`, `vars`, `kv_namespaces`, `triggers`, ...) and every environment the answers do not list is kept. An existing file is edited key by key: comments, key order, indentation and line endings outside the changed keys stay, a new managed key goes right after the managed key before it, and an object left empty is written `{}`; a new file is written with 2-space indentation, as biome formats it. A file the key editor cannot edit exactly (a duplicated key) is rewritten whole as JSON in its own indentation, with a warning that its comments are dropped; an unparseable file is refused. `$schema` points at whichever wrangler install resolves (`node_modules/...` isolated, `../../node_modules/...` hoisted). Refuses to apply, before writing anything, when `src/index.ts` is edited and there is no `src/app.ts`: move the plugin chain into `src/app.ts` exporting `build(server)`, then re-run. Scripts: `dev:worker` (`wrangler dev --port` on the `apiPreview` slot, `--env-file ../../.env`), `cf-typegen` (`wrangler types`), and `deploy` (`wrangler deploy --experimental-provision=false`) / `upload` (`wrangler versions upload --experimental-provision=false`) or, with `deployScripts=false`, `build:worker` (`wrangler deploy --dry-run --outdir <buildOutdir> --experimental-provision=false`, `dist` by default). With `environments` each becomes `<script>:<env>` with `--env <env>` before the provisioning flag (`build:worker:<env>` writes `<buildOutdir>/<env>`, or `<buildOutdir>` with `buildOutdirPerEnvironment=false`), and the bare script fails naming them unless `topLevelRelease` keeps it releasing the top-level Worker (see "Per-environment release scripts" below); release scripts still as generated follow the answers on re-apply (rewritten, or removed once no longer produced), customised ones are left alone. Adds `wrangler` as a dev dependency and the wrangler ignores to `apps/backend/.gitignore`. Answers: the Workers answers (`workerName` default `<app>-backend`; `workersDev` and `previewUrls` always written, `false` by default; `topLevelRelease`, default `false`), `deployScripts` (default `true`), `buildOutdir` (default `dist`), `buildOutdirPerEnvironment` (default `true`; `false` for a project recorded before 0.3.0), `observability` (default `true`; `<env>:true` or `<env>:false` overrides one environment) and `observabilitySampling` (default none; see "Workers Logs" below), `services` (`BINDING=worker`, optionally `#entrypoint`, comma-separated, each typed as a fetcher on `WorkerBindings`; each environment binds `<worker>-<env>` unless an `env:BINDING=worker` entry, optionally `#entrypoint`, overrides it - the entrypoint is kept unless given, and an override needs a top-level entry and a `backend-workers` environment). `services` entries are anbase's one by one, by `binding` (since 0.4.0): an entry the project added by hand under another binding name stays on every rewrite, one the answer stops naming is removed, and an `env` block the answers never listed is left alone. `workflows` (default none), `workflowSchedules` (default none), `durableWorkflow` (default the first `workflows` binding), `workflowJobsFile` (default `jobs`) and `workerTypesPath` (default `.wrangler/types/worker-configuration.d.ts`) run `@anbase/durable` jobs on Cloudflare Workflows: a `workflows` entry per Worker (owned by `binding` like `services`), generated `src/lib/workflows.ts` and `src/lib/durable.ts`, `runInBindings` in `src/lib/bindings.ts`, a seeded `src/<workflowJobsFile>.ts`, the export in `src/worker.ts`, and `cf-typegen`/`typecheck` that generate wrangler's types first - see "Durable jobs on Cloudflare Workflows" below. `durableObjects` (default none), `durableObjectStorage` (default `sqlite`), `durableObjectRoutes` (default none), `durableObjectRouteAuth` (default `session`), `durableObjectHibernation` (default `true`), `durableObjectNameMaxLength` (default `128`), `durableObjectRouteScopes` (default every `auth.mcpScopes` scope) and `durableObjectsDir` (default `objects`) declare app Durable Objects: a `durable_objects` binding per Worker (owned by `name`), an append-only migration per class, typed accessors, a seeded class file and an authenticated WebSocket route answered before Elysia - see "App Durable Objects and WebSocket routes" below. `containers` (default none) and the `container*` answers make some of those classes Cloudflare Containers: a `containers` entry per Worker (owned by `class_name`), the class seeded on `@cloudflare/containers`, a seeded Dockerfile, and `run<Class>Job` helpers that start one container per job and wait in a Workflow step for its report - see "Cloudflare Containers for jobs" below. Creates no Cloudflare resource: every deploy script turns wrangler's resource provisioning off (wrangler 4 defaults it on and creates any named R2 bucket, KV namespace or D1 database the account lacks) |
| `audit` | Append-only audit log on `@anbase/audit` (`requires: ["db", "backend"]`, not in any preset). Writes `packages/db/src/schemas/audit.ts` (`createAuditTable`, exported from the schemas barrel), `apps/backend/src/lib/audit.ts` (`auditLog()`, `auditedTransaction`, and the surface and actor-kind sets, generated or imported from the project with `audit.setsFrom`), the `<cursorKeyEnv>` key in `.env.example`, and, on a disk apply, two migrations through the project's own `db:generate`: the table, then a custom one whose triggers refuse `UPDATE`, `DELETE` and `TRUNCATE` and, with `db.appRole`, limit the role to `INSERT` and `SELECT` on the table. `observes: ["db", "auth"]` - a `db` re-apply that writes new app-role grants gets a revoke migration right after it, and with `auth` it writes `apps/backend/src/lib/audit-actor.ts` (`sessionActor(headers)`), in either apply order; with `auth.organizations`, `auth` records every organization change through it (`audit.authSurface`, `audit.serverActorKind`). `auditLog(executor?)` runs on a transaction the caller opened. See "Audit log" below |
| `rate-limit` | Rate limiting on `@anbase/rate-limit` (`requires: ["db", "backend"]` and what they require, not in any preset). Writes `apps/backend/src/lib/rate-limit.ts`: `rateLimiter({ limit, windowMs, keyPrefix? })`, a `RateLimiterPort`, and `rateLimitPlugin(options, guardOptions?)`, `@anbase/elysia`'s `rateLimitGuard` macro on a limiter of its own. `storage=memory` (default) counts per process and touches nothing in `packages/db`; `storage=database` adds `packages/db/src/schemas/rate-limit.ts` (`createRateLimitTable`, exported from the schemas barrel), runs the project's own `db:generate --name=rate_limit_table` on a disk apply (a plain migration: rows change in place), and adds `pruneRateLimits()`. `observes: ["backend-workers"]`: warns `RATE_LIMIT_PER_ISOLATE` with memory storage, in either apply order. Answers `storage`, `tableName`, `schema`; see "Rate limiting" below |
| `mcp` | An MCP Streamable HTTP endpoint on the backend through `@anbase/mcp` (`requires: ["base", "anbase", "shared", "backend"]`, not in any preset): `apps/backend/src/lib/mcp.ts` builds it with `createMcpEndpoint` (a logger named `mcp`, the answers, then the project's `mcpApp` spread last), `apps/backend/src/routes/mcp.ts` mounts it on the routes barrel with `mcpElysiaPlugin` at `path` (default `/mcp`, or `auth.mcpResourcePath` with token auth), and `apps/backend/src/<dir>/tools.ts` (seeded) names the server and returns each caller's tools. Every request is authenticated first: `auth=custom` (default) seeds `src/<dir>/authenticate.ts`, which refuses everyone until written; `session`, `mcp-token` and `mcp-auth` read the auth module's session, `mcpGuard` or `createMcpAuth`. `observes: ["auth"]`: a re-applied `auth` moves a token route with `auth.mcpResourcePath`, and a step that would leave a mode without what it needs is refused before anything is written. Answers `path`, `auth`, `scopes`, `maxResultBytes`, `legacy`, `allowedOriginHosts`, `allowedHosts`, `dir`; see the `anbase-mcp` skill's "The mcp CLI module" |
| `openapi` | An OpenAPI 3.1 document of the backend's own routes, generated by `@elysia/openapi` from their TypeBox and zod schemas (`requires: ["base", "shared", "backend"]`, `observes: ["auth"]`, not in any preset): `apps/backend/src/lib/openapi.ts` (`openapiRoutes`, mounted first on the routes barrel) serves it at `<path>/json` (default `/openapi/json`) with a Scalar or Swagger UI page at `<path>`, only where `OPENAPI_ENABLED=true` (`.env.example` sets it for local runs) or under a test runner, so a deploy that sets neither serves nothing, unless `production=true`; with the `auth` module applied, better-auth's schema-less `/api/auth/*` catch-all is left out (`excludeAuthCatchAll`); the seeded `openapi-app.ts` adds the project's own options (servers, security schemes), its `exclude.paths` joining the generated ones. Answers `path`, `specPath`, `ui`, `title`, `version`, `description`, `production`, `enableEnv`, `excludeAuthCatchAll`, `excludePaths`, `extensionFile`, `extensionExport`; see the `anbase-openapi` skill |
| `dev-mcp` | A dev-only MCP endpoint for the coding agent working on the project (`requires: ["base", "shared", "backend"]`, `observes: ["db"]`, not in any preset): `apps/backend/src/lib/dev-mcp.ts` (`devMcpRoutes`, mounted first on the routes barrel) serves `@anbase/mcp/dev`'s tools at `<path>` (default `/dev-mcp`): `recent_errors`, `recent_traces` (every request recorded through Elysia's trace), `recent_logs` (an `@anbase/logger` log ring, `devLogDestination`), `list_routes`, `db_schema` and `query_db` (with `db`, on a database connection of its own through `@anbase/db`; read only, enforced by Postgres: one statement per message, a `READ ONLY` transaction always rolled back, run as `pg_read_all_data` so file and signal functions are out of reach, session locks released, a statement timeout, results capped at the server) and `typecheck` (the project's own script). Mounted, and recording, only where `DEV_MCP_ENABLED=true` (`.env.example` sets it for local runs), read at startup, never `NODE_ENV`; it authenticates nobody, answering only loopback clients no proxy forwarded and local `Host` names. The seeded `dev-mcp-app.ts` adds sources, options, tools, client checks (`allowClient`, `onRefused`), the recorder, the log ring and the server info. Answers `path`, `enableEnv`, `tools`, `loopbackOnly`, `allowedHosts`, `logCapacity`, `requestCapacity`, `queryMaxRows`, `queryTimeoutMs`, `typecheckScript`, `typecheckDirs`, `typecheckTimeoutSeconds`, `extensionFile`, `extensionExport`; see the `anbase-dev-mcp` skill |
| `terraform` | A Terraform tree under `infra/terraform` (`dir`), not in any preset (`requires: ["base"]`): a root per environment (`environments`, default `dev,prd`) with its own state (`stateBackend`: `r2` default, `s3` or `local`), a `bootstrap` root that creates the R2 state bucket and issues one Cloudflare account token per job (`workers`, `hyperdrive`, `r2`, `plan`, `deploy`; no issued token can manage tokens), a Neon project per environment (`database`: `neon` default or `none`), and scripts: `bin/tf` (runs terraform with credentials from `~/.keys`, `keysDir`), `bin/write-token-keys`, `bin/ci-keys` and `bin/sync-answers`. `observes: ["db", "storage", "backend-workers", "cloudflare-workers"]` - in either apply order, `db.appRole` adds the role (created through SQL, never `neon_role`), `backend-workers` and `cloudflare-workers` add a Worker shell per environment they list (named, tagged and with Workers Logs as a deploy writes them), and with `backend-workers` a Hyperdrive (`edge`: `cloudflare` default or `none`) and, with `storage`, an R2 bucket per environment, whose ids and names `bin/sync-answers` records as `db.hyperdriveIds` and `storage.r2Buckets`. Runs nothing against a cloud: `terraform apply` is a step you run. Every name, region, version, token job and path is an answer; see "Terraform" below and the `anbase-terraform` skill |
| `github-actions` | GitHub Actions workflows, not in any preset (`requires: ["base"]`): `.github/workflows/ci.yml` on every pull request (a frozen install, the root scripts `lint`/`typecheck`/`test`/`build` that `biome` and `turborepo` add, and with `db` a Postgres service, `db:migrate` as the owner and a login for `db.appRole`), plus an actionlint job; `tf-plan.yml` (a read-only `plan -lock=false` per Terraform environment) and `tf-apply.yml` (manual, one job per environment behind a `terraform-<env>` GitHub environment) with `terraform` on remote state; `deploy.yml` with `backend-workers` or `cloudflare-workers` deploy scripts (runs ci, then per environment migrates the database and runs each app's `deploy:<env>`, gated by a `DEPLOY_<ENV>_ENABLED` variable); and `.github/bin/setup-ci`, a `gh` script that creates the environments and sets every secret and variable. Actions are pinned to full commit SHAs (a generated pin table), each workflow has `permissions: {}` and each job `contents: read`. `observes: ["anbase", "biome", "turborepo", "db", "terraform", "backend-workers", "cloudflare-workers"]`, in either apply order; `anbase upgrade` deletes a workflow the answers stop generating while it is unedited. Every name, trigger, runner, version, environment, secret and timeout is an answer; see "GitHub Actions" below and the `anbase-github-actions` skill |

### Agent files

The `anbase` module (in every preset) makes a new project ready for coding
agents with no manual step: instructions any agent reads, the anbase MCP
server and skills for Claude Code, and docs that match the installed
versions. An agent opening the project finds:

| File | Who reads it | What anbase writes |
|---|---|---|
| `AGENTS.md` | Codex, Cursor, Copilot, Gemini CLI, Claude Code and other agents ([agents.md](https://agents.md/)) | a block between `<!-- BEGIN:anbase-agent-rules -->` and `<!-- END:anbase-agent-rules -->`, kept current; the rest of the file is yours |
| `CLAUDE.md` | Claude Code | `@AGENTS.md` at the top, which Claude Code expands in place (an `@path` import), so it reads AGENTS.md even where a CLAUDE.md exists. A `CLAUDE.md` that is a link to `AGENTS.md` (or the reverse, or through a chain of links) is left as a link, with an `AGENTS_MD_LINKED` warning: anbase writes the block into the real file behind both names, with no `@AGENTS.md` import (it would import itself), and Claude Code reads it through either name |
| `.claude/settings.json` | Claude Code, once you trust the folder | the `anbase` marketplace (`extraKnownMarketplaces`), `"anbase-kit@anbase": true` (`enabledPlugins`), `ANBASE_MCP_SOURCES` (`env`), and `ANBASE_MCP_DOCS_SCOPES`/`ANBASE_MCP_DOCS_BY_SCOPE` (`env`) when `guidelineScopes`/`docsByScope` differ from the defaults |
| `.mcp.json` | Claude Code and other clients that read it | with `mcpConfig`, the anbase MCP server run from the project's own CLI |

Links are followed to the real file before anything is read, written or
deleted, every part of the path included (a directory that is a link, a link
to a file not created yet), so a link name is never written through or
deleted by mistake, and anbase never creates a directory a link leads into:

| On disk | `agents-md` (default) | `none`, `claude-md`, `anbase remove anbase` |
|---|---|---|
| `AGENTS.md` or `CLAUDE.md` a link (or chain) to another file in the project | the block goes in the file the link leads to; the link stays | the block leaves that file; a file left empty is deleted, the link stays |
| `CLAUDE.md` and `AGENTS.md` lead to one file (either direction, a hard link, or names a case-insensitive file system stores as one) | that file gets the block and loses any `@AGENTS.md` line; `AGENTS_MD_LINKED` | the block (and an `@AGENTS.md` line) leaves that file; with nothing left it is deleted and later runs do nothing and warn nothing |
| a link loop, a link out of the project (also through a directory link, such as `CLAUDE.md -> docs/AGENTS.md` with `docs` a link outside), or a link into a directory that does not exist or is a file | nothing written to either file; one warning naming the file: `AGENTS_MD_LINK_LOOP`, `AGENTS_MD_LINK_OUTSIDE` or `AGENTS_MD_LINK_NO_DIRECTORY` | `none`, `claude-md`: the same. `anbase remove anbase`: refused before anything is written (`MODULE_REVERT_FAILED`, exit 1), so the module stays applied with its block in place; fix the link and run the removal again |

Removing anbase with such a link (`CLAUDE.md -> gone/CLAUDE.md`):

```text
$ anbase remove anbase --yes
Module "anbase" (v0.2.0) failed during revert: CLAUDE.md leads into a directory that does not exist, so anbase could not take its block out of AGENTS.md and CLAUDE.md and stays applied. Create the directory the link leads into, or replace the link with a file.
  Manifest left unchanged. Fix the issue and re-run `anbase remove anbase`.
$ rm CLAUDE.md && echo '@AGENTS.md' > CLAUDE.md
$ anbase remove anbase --yes        # now takes the block out of AGENTS.md
```

The block, as `anbase init agentapp --preset api` wrote it, after
`anbase add openapi` (two of its five package lines shown):

```md
<!-- BEGIN:anbase-agent-rules -->

## anbase

This project is built on `@anbase` packages shared across projects. Before writing logging, error handling, auth, caching, rate limiting, MCP, durable jobs, object storage, email, or UI, forms, tables and data fetching, use the package that covers it. Each one ships the docs of its installed version: open its `llms.txt`, then read the section of `index.md` beside it that the index points to.

- `@anbase/db` (packages/db): Drizzle conventions: column helpers, keyset pagination, a list envelope, SQLSTATE checks, a lazy client proxy, a runtime-agnostic Postgres client factory, and a migration guard. Docs: `packages/db/node_modules/@anbase/db/dist/docs/llms.txt`.
- `@anbase/logger` (apps/backend, packages/db): pino setup: JSON to stdout, a redaction list and request-id child loggers. Docs: `apps/backend/node_modules/@anbase/logger/dist/docs/llms.txt`.

Change the project's modules through the anbase MCP server's tools or the `anbase` CLI (`anbase list`, `anbase add <module> --dry-run`, `anbase doctor`), never by editing `.anbase/manifest.json`. Keep this project's own vocabulary out of anbase packages: a need they do not cover is a feature request to anbase, not a fork.

### API

- OpenAPI document of every route: `GET http://localhost:8080/openapi/json` (by default served only where OPENAPI_ENABLED=true, which .env.example sets for local runs, or under a test runner; an extension file can override the gate). Read it before calling or changing the API.
- API reference page: `http://localhost:8080/openapi`.

anbase writes this block and `anbase upgrade --apply` keeps it current: edit outside the markers, or add guidelines under `.ai/guidelines/`.

<!-- END:anbase-agent-rules -->
```

What goes in the block:

- Each package in `guidelineScopes` (default `@anbase`) a workspace
  declares, with the workspaces that declare it, the summary its installed
  `package.json` gives, and the path to the `llms.txt` its installed version
  ships (`not installed yet; run bun install` before an install), at the
  layout `docsByScope` gives its scope. The same list as the MCP resource
  `anbase://project/docs`: a `guidelineScopes` or `docsByScope` other than
  the default is also written into the MCP server's environment
  (`ANBASE_MCP_DOCS_SCOPES`, `ANBASE_MCP_DOCS_BY_SCOPE`: `.claude/settings.json`
  `env` with `claudePlugin`, the server's `env` in `.mcp.json` with
  `mcpConfig`), so the two cannot disagree. Set them through these answers,
  not by hand.
- `### API` once the `openapi` module (the document's URL), the `mcp`
  module (the endpoint and where its tools live) or the `dev-mcp` module
  (the dev endpoint, its gate and its tools) is applied, on the local API
  origin from the port answers.
- `### Project guidelines`: every `.md` file under `guidelinesDir` (default
  `.ai/guidelines`), sorted by path, as written. A file named for a package,
  `<guidelinesDir>/<scope>/<name>.md` (`.ai/guidelines/@anbase/db.md`),
  replaces that package's line instead; an empty one drops the line.
  The block's own text is overridable the same way, one file per part
  (an empty file drops the part; a dropped heading keeps its section's
  lines). This is Laravel Boost's override-by-path, under its
  `.ai/guidelines` directory. The directory is walked one level at a time:
  a symlinked directory inside it is never entered, and a file (or file
  symlink) is read only when its real path is inside the guidelines
  directory itself; one that leads anywhere else is left out with a
  `GUIDELINE_SKIPPED` warning, including a file elsewhere in the project
  (`.ai/guidelines/team.md -> ../../.env` never reaches the committed
  AGENTS.md). To share a directory the project already keeps (team docs),
  point the answer at it instead of copying files in, so nothing drifts:
  `--answer anbase.guidelinesDir=docs/ai`; a guidelines directory that is
  a link to another directory in the project (`.ai/guidelines ->
  ../docs/ai`) is read the same way. To share a single file kept elsewhere,
  copy it into the directory. A guidelines directory that is itself a link
  out of the project is not read.

  | File under `<guidelinesDir>` | Replaces |
  |---|---|
  | `anbase/heading.md` | the `## anbase` heading |
  | `anbase/intro.md` | the paragraph above the package lines |
  | `anbase/modules.md` | the paragraph below them |
  | `anbase/api-heading.md` | the `### API` heading |
  | `anbase/guidelines-heading.md` | the `### Project guidelines` heading |
  | `anbase/footer.md` | the closing line (`anbase writes this block ...`) |

When it changes: at the end of every `anbase init`, `add` and `remove`
(after the modules ran, so a package or module a run adds is in it), and on
`anbase upgrade --apply`, in both ownership modes. In a create-once
project that is the one part of a project file anbase edits: the upgrade's
dry run lists it under `refreshes`. `anbase doctor` reports a block behind
the project (a package installed or updated, a module applied, a guideline
edited) as `MANAGED_CONTENT_STALE`, with `anbase upgrade --apply` as the fix.
A managed project's dry run lists the same under `refreshes`. Warnings the
refresh records (`GUIDELINE_SKIPPED`, `AGENTS_MD_BROKEN_MARKER`, the `AGENTS_MD_LINK_*` codes,
`REFRESH_FAILED`) are in `anbase doctor --json`'s `findings` (severity
`warn`, the warning's own `code`, `fix` its hint) and in the upgrade dry
run's `warnings`, dry run and `--apply` alike.

| Answer | Type | Default | Effect |
|---|---|---|---|
| `anbase.registry` | `npm`, `verdaccio` | `npm` | where `@anbase/*` installs from. `npm` writes no `bunfig.toml` and needs no secret. `verdaccio` writes the `@anbase` scope for a local registry on `127.0.0.1:4873`, for contributors testing unpublished builds; a CI runner cannot reach it |
| `anbase.agentInstructions` | `agents-md`, `claude-md`, `none` | `agents-md` (`claude-md` for a project recorded before anbase 0.2.0) | `agents-md`: the AGENTS.md block, and the CLAUDE.md section anbase 0.1.0 wrote is taken out while unedited. `claude-md`: only that CLAUDE.md section, as before. `none`: neither; anbase's block is taken out (AGENTS.md deleted if nothing else was in it). The `@AGENTS.md` import goes only when that removal of anbase's block leaves no AGENTS.md: an import in a project anbase never wrote a block for is the project's and stays |
| `anbase.claudeImport` | boolean | `true` | with `agents-md`, `@AGENTS.md` at the top of CLAUDE.md (created when missing) |
| `anbase.guidelinesDir` | a directory relative to the project root, or empty | `.ai/guidelines` | where the project's guidelines and package overrides live; empty reads none. A path that leads out of the project (a symlink) is not read |
| `anbase.guidelineScopes` | comma-separated npm scopes | `@anbase` (the MCP server's own `docsScopes` default) | the scopes whose installed packages the block lists; another value is also `ANBASE_MCP_DOCS_SCOPES` for the MCP server |
| `anbase.docsByScope` | a one-line JSON object keyed by scope (`{"@acme":{"layout":{"dir":"docs","index":"index.txt"},"server":"acme-docs"}}`), or empty | empty: every scope at `dist/docs/llms.txt` | one scope's docs `layout` inside the package and search `server`, the shape `ANBASE_MCP_DOCS_BY_SCOPE` takes, which it is also written as; each key must be one of `guidelineScopes` (refused otherwise, before anything is written) |
| `anbase.claudePlugin` | boolean | `true` (`false` for a project recorded before anbase 0.2.0) | the `.claude/settings.json` keys above |
| `anbase.pluginMarketplaceSource` | `github`, `git`, `directory` | `github` | the `extraKnownMarketplaces` source type: `{ "source": "github", "repo" }`, `{ "source": "git", "url" }` or `{ "source": "directory", "path" }` |
| `anbase.pluginMarketplace` | `OWNER/REPO` with `github`, an `https://`, `ssh://` or `git@host:` URL with `git`, a path with `directory` | `anbturki/anbase` | where the marketplace is read from; a value of the wrong kind for the source is refused |
| `anbase.pluginMarketplaceName` | letters, digits, `.`, `_`, `-`, at most 64 | `anbase` | the key under `extraKnownMarketplaces` and the part after `@` in `enabledPlugins`: it must be the `name` the marketplace's own `marketplace.json` declares, or Claude Code enables nothing (and says nothing) |
| `anbase.pluginName` | same | `anbase-kit` | the plugin enabled, `<pluginName>@<pluginMarketplaceName>` |
| `anbase.pluginMcpSources` | comma-separated `project`, `checkout`, `plugin-data`, or empty | `project,plugin-data` | `ANBASE_MCP_SOURCES` for the plugin's MCP server (see "MCP server"): the project's own pinned CLI when it has one, else the plugin's copy; empty leaves the plugin's default |
| `anbase.mcpConfig` | boolean | the opposite of `claudePlugin` (`false` for a project recorded before anbase 0.2.0) | `.mcp.json` with the server below, and `@anbase/cli` pinned as a root devDependency unless the project declares it |
| `anbase.mcpServerName` | letters, digits, `_`, `-`, at most 64 | `anbase` | the server's name in `.mcp.json` |

The `.mcp.json` entry (`mcpConfig=true`):

```json
{ "mcpServers": { "anbase": { "command": "bun", "args": ["run", "--silent", "anbase", "mcp"] } } }
```

With `guidelineScopes` or `docsByScope` other than the default the entry
also holds `"env": { "ANBASE_MCP_DOCS_SCOPES": "@anbase,@acme", ... }`.

A fork's marketplace, enabled for everyone who opens the project:

```sh
anbase add anbase --force --yes \
  --answer anbase.pluginMarketplaceSource=git \
  --answer anbase.pluginMarketplace=https://git.example.com/acme/plugins.git \
  --answer anbase.pluginMarketplaceName=acme-tools --answer anbase.pluginName=acme-kit
```

writes `"extraKnownMarketplaces": { "acme-tools": { "source": { "source":
"git", "url": "https://git.example.com/acme/plugins.git" } } }` and
`"enabledPlugins": { "acme-kit@acme-tools": true }`, and removes the keys the
previous answers wrote while they still hold anbase's values.

`bun run` finds the `anbase` bin in the project's `node_modules` (from any
directory below the root) and fails with `Script not found "anbase"`
before an install, rather than fetching an unscoped `anbase` package from
a registry as `bunx anbase` would.

Adopting it in an existing project (recorded before anbase 0.2.0, which
keeps its CLAUDE.md section and gets no new files until it opts in):

```sh
anbase add anbase --force --yes \
  --answer anbase.agentInstructions=agents-md --answer anbase.claudePlugin=true
```

On disk: `AGENTS.md` (the block appended after any text you have),
`CLAUDE.md` with `@AGENTS.md` first and the 0.1.0 section gone,
`.claude/settings.json` with the plugin keys (your own keys stay). Commit
them. In a managed project, `anbase upgrade anbase --answer
anbase.agentInstructions=agents-md --apply` does the same.

Gotchas:

- **Two anbase MCP servers.** The plugin already serves the anbase MCP
  server to Claude Code, so `.mcp.json` defaults off while `claudePlugin` is
  on. Turning both on gives Claude Code the same tools twice under two
  names (Claude Code deduplicates a plugin server only when its command
  matches, and the two commands differ).
- **The plugin installs only after you trust the folder**, from the
  public `anbturki/anbase` GitHub repository; a cloud
  session ignores these keys and loads the plugins enabled on the account.
- **A settings file that cannot be edited as JSON** (comments, a syntax
  error) is left alone with a `CONFIG_LEFT_ALONE` warning naming the keys to
  set by hand.
- **Edit outside the markers.** Text between them is replaced on the next
  refresh; a lone begin marker with no end marker makes anbase leave
  AGENTS.md alone and warn (`AGENTS_MD_BROKEN_MARKER`), on a refresh and on
  `anbase remove anbase` alike: delete or complete the marker by hand.
- **Codex reads at most 32 KiB of AGENTS.md by default.** Long guidelines
  belong in a skill or a doc the block points to.
- **Next.js writes its own AGENTS.md block** into `apps/client` when `next
  dev` detects an agent (`agentRules`, Next.js 16.3+), pointing at the docs
  of the installed `next` only; anbase's block stays at the root. Set
  `agentRules: false` in `next.config.ts` if you want one file.
- **The docs paths follow the install layout.** Bun's isolated linker
  installs into each workspace's `node_modules` (the paths above); a
  hoisted install puts them under the root `node_modules`. The block shows
  wherever the package resolved when it was last refreshed.

### Extension points (seeded files)

Your own routes, tables, queries and config go in files anbase writes once
and never touches again (`seeded` in the manifest). Each generated barrel,
which anbase keeps updating, already imports one, so you never edit a
generated file to add your code, and `anbase upgrade` never reports your
code as `merged` or `conflict`.

- Use the seeded file for anything the project adds: a route, a table, a
  query helper, a config value. Edit a generated (`owned`) file only to
  change what anbase generated; `upgrade` merges those edits against
  template changes.
- A seeded file is never re-rendered, merged or given a base. `upgrade`
  writes it only when the project never had it, and never recreates one you
  deleted (remove its import from the barrel too).
- `anbase remove <module>` keeps the module's seeded files unless you
  answer Yes to deleting them, and never deletes a file you had at that path
  before the module ran.

| Module | Generated barrel | Seeded file (default) | How your code is reached |
|---|---|---|---|
| `backend` | `apps/backend/src/routes/index.ts` | `apps/backend/src/routes/app.ts`, exporting `appRoutes` | `routes` mounts it: `new Elysia().use(appRoutes)`, so its routes join the typed `App` |
| `shared` | `packages/shared/config/index.ts` | `packages/shared/config/app.ts`, exporting `appConfig` | `config.app` |
| `db` | `packages/db/src/index.ts` | `packages/db/src/app.ts` | `export *` from the db package |
| `db` | `packages/db/src/schemas/index.ts` | `packages/db/src/schemas/app.ts` | `export *` from the schemas barrel, so drizzle-kit and the client's `schema` see its tables |
| `auth` | `apps/backend/src/lib/auth-extension.ts` | `apps/backend/src/lib/auth-app.ts`, exporting `appAuth` | its `plugins` are spread last into `betterAuth`; `organizationHooks`, `rolePermissions` and `allowSignUp` are read by the organization and sign-up code (see the `anbase-auth` skill) |
| `auth` | `apps/client/src/lib/auth-client-extension.ts` | `apps/client/src/lib/auth-client-app.ts`, exporting `appAuthClient` | its `plugins` are spread last into `createAuthClient`; `organization` is `organizationClient()`'s options |
| `email` | `apps/backend/src/lib/email.ts` | `apps/backend/src/lib/email-app.ts`, exporting `appEmail` | its `hooks`, `overrides` and `plugins` wrap the email port; an `EMAIL_PROVIDER` its `adapters` name selects that adapter (see "Email") |
| `mcp` | `apps/backend/src/lib/mcp.ts` | `apps/backend/src/<dir>/tools.ts` (`mcp.dir`, default `mcp`), exporting `mcpApp` | spread last into `createMcpEndpoint`: its `info` and `tools(caller)`, and any endpoint option it sets |

Answers (set at `init`/`add`, recorded in the manifest):

| Answer | Type | Default | Effect |
|---|---|---|---|
| `backend.extensionFile` | camelCase file name, or empty | `app` | names `src/routes/<name>.ts`; not `index`, `auth`, `stripe`, `polar`. Empty: no seeded file, and the barrel is `new Elysia().get("<healthPath>", ...)` with no import |
| `backend.extensionExport` | camelCase identifier | `appRoutes` | the plugin the routes barrel imports and mounts; not `Elysia`, `routes` or another module's `*Routes` |
| `shared.extensionFile` | camelCase file name, or empty | `app` | names `config/<name>.ts` and the key: `config.<name>`; not `index`, `env`, `server`, `database`, `cors`, `log`. Empty: no seeded file, no import, no extra key |
| `shared.extensionExport` | camelCase identifier | `appConfig` | the object the config imports; not `config`, `env`, `schema`, `z`, `loadEnv`, `blankAsUnset` |
| `db.extensionFile` | camelCase file name, or empty | `app` | names both `src/<name>.ts` and `src/schemas/<name>.ts`; not `index`, `client`, `schemas`, `auth`, `audit` (the `auth` and `audit` modules' schema files). Empty: neither file, and both barrels stay as they were before extension points (the schemas barrel keeps its `export {};`) |
| `auth.extensionFile`, `auth.clientExtensionFile` | lowercase file name (letters, digits, `-`), or empty | `auth-app`, `auth-client-app` | name the auth extension files in each side's `src/lib`; not a file the auth module (or another module) generates there. Empty: no seeded file; the generated `*-extension.ts` holds an empty extension |
| `auth.extensionExport`, `auth.clientExtensionExport` | camelCase identifier | `appAuth`, `appAuthClient` | the object each extension file exports |
| `email.extensionFile` | lowercase file name (letters, digits, `-`), or empty | `email-app` | names `apps/backend/src/lib/<name>.ts`; not `email`, nor a file or directory already in the project. Empty: no seeded file, and `email.ts` is exactly what `email` 0.3.1 wrote |
| `email.extensionExport` | camelCase identifier | `appEmail` | the object the extension file exports; not a JavaScript reserved word, nor a name `email.ts` already uses (`adapter`, `provider`, `emailPort`, `loadEnv`, ...: the refusal lists them all) |

Every `*.extensionExport` refuses a JavaScript reserved word (`default`,
`class`, `let`, `this`, `import`, ..., plus `arguments`, `eval` and
`undefined`): `backend: extensionExport "class" is a JavaScript reserved
word; pick another name.` A name taken by generated code fails before
anything is written:
`backend: extensionFile "auth" is already used by generated code; pick a
name other than index, auth, stripe, polar.` File names are compared
ignoring case (`iNdex` is refused too), since macOS and Windows open
`index.ts` for it; export names are case-sensitive.

To turn a point off, pass an empty value. The barrel is then exactly what
the module wrote before extension points existed, and nothing is seeded:

```sh
anbase init app --preset api --answer backend.extensionFile= --answer shared.extensionFile= --answer db.extensionFile=
```

Use this for a project that keeps its code in its own files and does not
want the extra import. Turning a point off on an existing project with
`anbase upgrade --answer <module>.extensionFile= --apply` moves the barrel
back (a normal owned-file merge) and leaves the seeded file on disk: delete
it yourself once nothing imports it.

Examples (each typechecks in a generated `api` project):

```ts
// apps/backend/src/routes/app.ts
import { Elysia } from "elysia";

export const appRoutes = new Elysia({ name: "appRoutes" }).get("/mine", () => ({ mine: true }));
```

```ts
// packages/db/src/schemas/app.ts - then `bun run db:generate` in packages/db
import { pgTable, text } from "drizzle-orm/pg-core";

export const note = pgTable("note", {
  id: text("id").primaryKey(),
  body: text("body").notNull(),
});
```

```ts
// packages/db/src/app.ts
import { eq } from "drizzle-orm";
import { database } from "./client";
import { note } from "./schemas";

export async function findNote(id: string) {
  const [row] = await database.db.select().from(note).where(eq(note.id, id));
  return row;
}
```

```ts
// packages/shared/config/app.ts - read as config.app.pageSize
export const appConfig = {
  pageSize: 20,
} as const;
```

Adopting them in a project scaffolded before they existed:

```sh
anbase upgrade            # dry run: lists the barrels as fast-forward and the files under "Seeded files" as new
anbase upgrade --apply
```

On disk: each barrel gains its import line (a normal owned-file merge, so
your own edits to a barrel are kept or shown as a conflict), and each
seeded file is written once. If you already mounted routes by hand in
`routes/index.ts`, move them into `routes/app.ts` afterwards.

Gotchas:

- Renaming with `--answer backend.extensionFile=<name>` on `upgrade`
  seeds the new file and moves the barrel's import; the old file stays
  (it is yours) and should be deleted by hand once its code has moved.
- A seeded file is not re-created after you delete it, but the barrel still
  imports it until you remove that line, so the build fails with a missing
  module.
- Values from the environment belong in the seeded file too: give it its
  own schema, and add the variables to `.env.example` yourself (anbase
  never adds keys it did not generate):

  ```ts
  // packages/shared/config/app.ts
  import { loadEnv } from "@anbase/env";
  import { z } from "zod";

  const env = loadEnv(z.object({ PAGE_SIZE: z.coerce.number().int().positive().default(20) }));

  export const appConfig = {
    pageSize: env.PAGE_SIZE,
  } as const;
  ```

### Health route

The `backend` module generates one liveness route: `GET <healthPath>`
answers `200` with `{ "status": "ok" }`, and the access log's `skipPaths`
starts with the same path, so probes do not fill the log. Both read the one
`backend.healthPath` answer, so they cannot drift. It checks only that the
process serves requests: no database or binding is touched.

| Answer | Type | Default | Effect |
|---|---|---|---|
| `backend.healthPath` | a path of `/`-separated segments of `a-z`, `0-9`, `.`, `_`, `-` (`/__health`, `/.well-known/health` work); no `.` or `..` segment, no trailing slash, no uppercase, no `:param` or `*`; not under `/api/auth`, `/api/webhooks`, `/auth` or the recorded `auth.publishedPrefix` | `/healthz` | the path in `src/routes/index.ts`, and the first `skipPaths` entry in `src/index.ts` (or `src/app.ts` with `backend-workers`) |
| `backend.logSkipPaths` | comma-separated paths, each following the same rules except the mount one; or empty | empty | more `skipPaths` entries after the health path, in order (a repeat of the health path is listed once), e.g. `/metrics,/api/ready` for other probes |

Use `/api/healthz` when the deploy sends only `/api/*` to the backend, as a
same-origin setup does (the web app on `<host>/*`, the API Worker on
`<host>/api/*`, the shape `client.sameOriginApiProxy` pairs with):
`/healthz` there reaches the web app and 404s.

```sh
anbase init app --preset api --answer backend.healthPath=/api/healthz \
  --answer backend.logSkipPaths=/api/ready
```

```ts
// apps/backend/src/routes/index.ts (generated)
export const routes = new Elysia().use(appRoutes).get("/api/healthz", () => ({ status: "ok" }));

// apps/backend/src/index.ts (generated)
.use(accessLogPlugin(logger, { skipPaths: ["/api/healthz", "/api/ready"] }))
```

With both answers at their defaults the files are exactly what earlier
versions generated.

Changing either in an existing project:

```sh
anbase upgrade backend --answer backend.healthPath=/api/healthz          # dry run: routes/index.ts and index.ts (or app.ts) as fast-forward
anbase upgrade backend --answer backend.healthPath=/api/healthz --apply
```

On disk: the route and the `skipPaths` list move (a normal owned-file
merge, so your own edits to those files stay or show as a conflict), and
the manifest records the answers. Nothing else changes: no env var, secret
or migration. `anbase add backend --force --answer ...` records the answers
but leaves existing files as they are; use `anbase upgrade`.

Gotchas:

- The old path stops answering in the same apply. Point every probe
  (uptime monitor, load balancer, `compose` or Kubernetes healthcheck,
  deploy smoke test) at the new path first; anbase generates none of
  them, so it cannot move them for you. To serve both while they move,
  add `.get("/healthz", () => ({ status: "ok" }))` to your seeded
  `src/routes/app.ts` and delete it once nothing calls it.
- A health path under a mount generated routes use is refused, because
  the two would shadow each other: `--answer
  backend.healthPath=/api/auth/healthz: it is under /api/auth, which
  generated routes use; pick a path outside /api/auth, /api/webhooks,
  /auth.` The project's `auth.publishedPrefix` is checked both ways: a
  health path under it is refused, and so is a prefix covering the recorded
  health path (`auth: publishedPrefix /account covers the backend health
  path /account/healthz; pick another prefix, or move the health route
  with --answer backend.healthPath=<path>.`).
- A project recorded before these answers existed renders `/healthz` and
  no extra paths, exactly what it has, so `anbase upgrade` reports nothing
  for it until you pass an answer.
- Adding or removing `backend-workers` moves the plugin chain between
  `src/index.ts` and `src/app.ts` with the `skipPaths` list the file
  already has, as long as the file is what anbase generated, either as
  written or as the project's own biome formats it (its `biome.json`,
  `extends` included: quote style, line width, a long list wrapped over
  several lines). `anbase remove backend-workers` writes `src/index.ts`
  back unformatted; run `bun run lint:fix` after it. If biome itself fails,
  `add` stops with `apps/backend/src/index.ts could not be compared with
  what anbase generated, because the project's biome failed: <error>`
  instead of reporting local changes; fix the biome error and re-run.
- A bad value fails before anything is written: `--answer
  backend.healthPath takes a lowercase path such as /healthz or
  /api/healthz, not "/api/:id".` A hand-edited manifest value is checked
  the same way before anything is written: by `add` (the module it
  re-applies, and every applied module observing one it applies),
  `upgrade`, and `remove` (every module observing the one removed). A
  recorded `null` counts as unset, so the default applies: `recorded answer backend.logSkipPaths takes comma-separated
  lowercase paths such as /api/metrics, or empty, not "/a,,/b".`

### Local ports

`base` answers set every port a module generates:

- `portBlock` (integer 1024-65528): spans eight host ports, `+0` web,
  `+1` api, `+2` postgres, `+3` redis, `+4` worker preview (the client
  Worker), `+7` apiPreview (the backend Worker's `dev:worker`). `+5` and
  `+6` stay free for a docs site and an admin app of your own, which no
  module generates.
- `webPort`/`apiPort`/`postgresPort`/`redisPort`/`previewPort`/`apiPreviewPort`
  (1024-65535): each overrides its slot. A slot answer beats the block, the
  block beats the defaults (3000/8080/5432/6379/8787/8788). Two slots
  resolving to one port are rejected before any file is written.
- `bindAddress` (IPv4, default `127.0.0.1`): the host address compose
  publishes on; `0.0.0.0` publishes on every interface. Local URLs
  (`DATABASE_URL`, `REDIS_URL`, `NEXT_PUBLIC_API_URL`, `BETTER_AUTH_URL`,
  `WEB_APP_URL`) use it as their host through `localHost(ctx)`; `127.0.0.1`
  and `0.0.0.0` give `localhost`.

```sh
anbase init app --answer base.portBlock=3900
```

Every module reads them through `projectPorts(ctx)` (`src/modules/ports.ts`)
off base's recorded answers; `DEFAULT_PORTS`/`CONTAINER_PORTS` there are the
only port literals under `src/modules` (`tests/ports.test.ts` enforces it).
Inside containers postgres/redis keep 5432/6379. The client's `dev` is
`next dev -p <web>`; `NEXT_PUBLIC_API_URL`, `BETTER_AUTH_URL` and the
unproxied auth client's fallback `baseURL` use the api slot. `shared`'s
`TRUSTED_ORIGINS` in `.env.example` defaults to the web slot's URL (the zod
default in the config stays empty).

`db` answers set the local Postgres credentials the container creates and
both `DATABASE_URL`s connect with (dev credentials, not secrets):

- `db.user` (default `postgres`) and `db.database` (default `app`): a
  lowercase Postgres identifier, `^[a-z_][a-z0-9_]{0,62}$`.
- `db.password` (default `postgres`): `^[A-Za-z0-9._~-]+$`, so the URL never
  needs escaping.

`db.noticeLogLevel` (default `debug`; one of `fatal`, `error`, `warn`,
`info`, `debug`, `trace`, `silent`) is the level `packages/db/src/client.ts`
logs Postgres NOTICE messages at, through an `@anbase/logger` logger named
`db` on the project's `LOG_LEVEL`, as their `severity`, `code` and `message`
only. Without it postgres.js would print every notice with `console.log`.
`silent` drops them. Change it, or adopt it in a project generated before
`db` 0.8.0, with `anbase upgrade db --answer db.noticeLogLevel=info --apply`
(or plain `anbase upgrade db --apply` for the default): it rewrites the
client (fast-forward, or a three-way merge when edited) and installs
`@anbase/logger` in `packages/db`. The options behind it are in `anbase-db`,
"Postgres NOTICE messages".

### Client start script

The `client` module writes `apps/client`'s `start` like `dev`: it loads the
workspace-root `.env` and passes the web port, because `next start` binds
`-p`, else `$PORT`, else 3000, and the root `.env` holds the backend's
`PORT`.

| Answer | Type | Default | Effect |
|---|---|---|---|
| `client.startScript` | `local` or `stock` | `local` (`stock` for a project recorded before `client` 0.4.0) | `local`: `bun --env-file=../../.env next start -p <web port>`. `stock`: create-next-app's `next start`, which binds `$PORT`; use it when a host (a container platform, a PaaS) sets `PORT` for the web process |

```sh
anbase init app --preset web --answer base.portBlock=3900
# apps/client/package.json: "start": "bun --env-file=../../.env next start -p 3900"
```

- The script is rewritten only while it is create-next-app's `next start`
  or anbase's own `local`-mode render - since 0.4.1, also its exact render
  at the web port the project's files were last recorded with, so a web
  port change alone still moves it even if `startScript` does not change
  in the same upgrade. A `start` at any other port, or any other edit, is
  kept. `local` also writes one where the project has none; `stock` never
  adds one to a project that removed it.
- A missing root `.env` is fine: `bun --env-file` skips a file that does
  not exist.
- Adopting it in an existing project: `anbase upgrade client --answer
  client.startScript=local --apply`. Without the answer, `upgrade` records
  `stock` and leaves `start` as it is (see "Answers a module added later").
  `--answer base.portBlock=<n>` later moves the `-p` port too.

### Least-privilege app role

By default the runtime connects to Postgres as the owner, which can run DDL
and drop tables. Set `db.appRole` to give the runtime its own role that can
only read and write rows. Leave it empty (the default) and nothing below is
generated. Row-level security and production passwords stay with the project
(IaC or the platform).

```sh
anbase init app --preset api --answer db.appRole=app_user
cp .env.example .env && docker compose up -d --wait postgres
cd packages/db && bun run db:migrate && bun run test:app-role
```

With the role set, the runtime connects as it and migrations run as the
owner, from two variables in `.env.example`:

```sh
DATABASE_APP_ROLE_PASSWORD=app_role
DATABASE_URL=postgres://app_user:${DATABASE_APP_ROLE_PASSWORD}@localhost:5432/app
DATABASE_MIGRATION_URL=postgres://postgres:postgres@localhost:5432/app
```

Bun expands `${DATABASE_APP_ROLE_PASSWORD}` when it loads the file, so the
password is written once.

| Answer | Type | Default | Effect |
|---|---|---|---|
| `db.appRole` | text: empty or a lowercase identifier; not `public`, `none`, `current_*`, `session_user`, `pg_*` or `db.user` | `""` (off) | Role the grants go to. A migration creates it `NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE` only if missing |
| `db.appRoleAccess` | `dml` \| `read` | `dml` | `dml`: select, insert, update, delete, plus `USAGE` on sequences. `read`: select only |
| `db.appRoleSchema` | lowercase identifier | `public` | Schema granted on (`USAGE`, all tables, default privileges) |
| `db.revokePublicCreate` | boolean | `true` | `REVOKE CREATE ON SCHEMA <schema> FROM PUBLIC` |
| `db.appRoleLedgerRead` | boolean | `true` | `SELECT` on drizzle's ledger (`drizzle.__drizzle_migrations`), for a startup pending-migrations check as the app role |
| `db.appRolePasswordEnv` | env var name | `DATABASE_APP_ROLE_PASSWORD` | The role's password: `DATABASE_URL` reads it, and with `compose` the local Postgres gives the role `LOGIN` with it on its first start |
| `db.appRolePassword` | text: letters, digits and `. _ ~ -` | `app_role` | The dev value `.env.example` gives `<appRolePasswordEnv>`; a dev credential, not a secret. Limited to URL-safe characters because `DATABASE_URL` embeds it unescaped |
| `db.migrationUrlEnv` | empty or env var name | `""`: `DATABASE_MIGRATION_URL` while `db.appRole` is set, else `DATABASE_URL` | The variable `drizzle.config.ts` and the grant tests read the owner URL from. `DATABASE_URL` is refused while `db.appRole` is set: it connects as the app role, which cannot migrate |

What an apply writes with `db.appRole` set:

- `packages/db/drizzle/<NNNN>_app_role_grants.sql`: created by the project's
  own `bun run db:generate --custom --name=app_role_grants` (drizzle-kit's
  custom-migration path), then filled with the grant SQL. Its first line,
  `-- anbase:app-role {...}`, records the grants it leaves; never edit it.
- `packages/db/src/app-role.test.ts` and a `test:app-role` script: nine
  tests with `dml`, ten with `read`, one fewer with
  `revokePublicCreate=false` (no create-denied test), against a migrated database, connecting with the owner URL and
  switching to the app role in rolled-back transactions (no elevated
  attributes, DML or read on tables later migrations create, every existing
  table readable, no truncate/drop/alter, no create in the schema, ledger
  readable and not writable). Not in the package's `test` script: it needs a
  running database.
- With `compose`: `packages/db/initdb/app-role.sql` mounted at
  `/docker-entrypoint-initdb.d`, `<appRolePasswordEnv>` on the postgres
  service (`${VAR:?...}`, so compose refuses to start without it) and in
  `.env.example` (dev value `db.appRolePassword`, default `app_role`). It runs only when `volumes/postgres`
  is empty: on an existing volume, run `ALTER ROLE app_user LOGIN PASSWORD
  '...'` once as the owner, or recreate the volume.
- `.env.example`: `<appRolePasswordEnv>` (dev value `db.appRolePassword`), then
  `DATABASE_URL` as the app role (`postgres://<role>:${<appRolePasswordEnv>}@...`),
  then the owner URL under `<migrationUrlEnv>`. With `compose`, the backend
  service's `DATABASE_URL` is the app role too
  (`${<appRolePasswordEnv>:?...}`, so compose refuses to start without it).
  With `db.appRole` empty, `DATABASE_URL` stays the owner URL, as before.

Changing an answer later never edits a migration; it adds a delta
migration, in one command:

```sh
anbase upgrade db --answer db.appRoleAccess=read            # dry run: lists the migration under "After --apply"
anbase upgrade db --answer db.appRoleAccess=read --apply    # records the answer, writes <NNNN>_app_role_grants.sql
cd packages/db && bun run db:migrate
```

`--apply` writes the files, records the answer, runs the installs, then runs
the project's own `db:generate --custom` on the project to write the delta.
`anbase add db --force` still writes it too.

| Change | Delta migration |
|---|---|
| empty -> a role | the full grants |
| `dml` -> `read` | revokes insert, update, delete and sequence usage (existing tables and default privileges) |
| `read` -> `dml` | grants them |
| `appRoleLedgerRead` either way | grants or revokes the ledger `SELECT` and `USAGE` on `drizzle` |
| `revokePublicCreate` `false` -> `true` | `REVOKE CREATE ... FROM PUBLIC` |
| a new `appRoleSchema` | revokes everything on the old schema, grants on the new one |
| a role -> empty | revokes the role's grants; the role itself stays |
| a role -> another role | refused: turn it off first, then set the new name |
| `revokePublicCreate` `true` -> `false` | refused: re-granting `CREATE` to `PUBLIC` is written by hand |

A refused change fails `anbase upgrade`, dry run or `--apply`, before
anything is written or recorded:

```text
error Refusing to upgrade: db: appRole cannot change from app_user to other_role in a migration anbase writes: ...
       Nothing was written or recorded.
```

Turning `db.appRole` on in an existing project (`anbase upgrade db --answer
db.appRole=app_user --apply`) updates `.env.example`, `compose.yaml` and
`drizzle.config.ts`, but never the project's own `.env`: copy
`<appRolePasswordEnv>`, the new `DATABASE_URL` and `DATABASE_MIGRATION_URL`
into it by hand, or `db:generate` fails with `DATABASE_MIGRATION_URL is not
set`. On an existing `volumes/postgres` the initdb script does not run; give
the role a login once as the owner (`ALTER ROLE app_user LOGIN PASSWORD
'...'`).

Traps:

- The password is placed into `DATABASE_URL` as it is
  (`postgres://app_user:${DATABASE_APP_ROLE_PASSWORD}@...`), with no
  percent-encoding. `db.appRolePassword` only accepts URL-safe characters,
  but the value a project puts in its own `.env` is not checked: a real
  password with `@`, `:`, `/`, `#`, `?` or `%` breaks the URL (the driver
  reports a wrong host or a failed login). The initdb script accepts any
  value, so the role is created fine and only the connection fails. Use a
  password of letters, digits and `. _ ~ -` (a long random one loses
  nothing), or write `DATABASE_URL` in `.env` by hand with the password
  percent-encoded while `<appRolePasswordEnv>` keeps it raw.
- An apply that fails after `db:generate --custom` ran leaves an empty
  `<NNNN>_app_role_grants.sql`; the next apply fills it (see the last
  gotcha under "Audit log"), so do not `db:migrate` in between.
- Migrate as the owner, always the same role: `ALTER DEFAULT PRIVILEGES`
  covers only tables created by the role that ran it. Never migrate through
  the app-role URL or a Hyperdrive/pooler URL.
- On Neon, never create the app role in the Console, API, CLI or Terraform's
  `neon_role`: those roles join `neon_superuser` (`BYPASSRLS`,
  `pg_write_all_data`), which ignores these grants. Let the migration create
  it, then give it a password in SQL as the owner (`ALTER ROLE app_user LOGIN
  PASSWORD '...'`).
- The grant tests use `SET LOCAL ROLE`. A non-superuser owner that created
  the role (Neon, RDS) holds it with `ADMIN` but not `SET` on Postgres 16+,
  so every test fails with a permission error until the owner runs
  `GRANT app_user TO <owner> WITH SET TRUE`. Run them against the local
  compose Postgres by default.
- The DML default grant covers every table later migrations create. For an
  append-only audit log use the `audit` module, which revokes it on its table
  (see "Audit log"); for any other table whose rows must never change, list
  it in `db.appendOnlyTables` (see "Append-only tables").

### Append-only tables

Use `db.appendOnlyTables` for a table whose rows are written once and never
changed or removed: an event log, a ledger, a history table. anbase writes a
custom migration that refuses `UPDATE`, `DELETE` and `TRUNCATE` on it for every
role, the owner included, and with `db.appRole` also revokes the app role's
`UPDATE` and `DELETE` there. Without it, the app role's DML grant covers every
table and append-only stays a convention. For an audit trail (who did what,
with redaction and cursor paging) use the `audit` module instead, which does
the same for its own table, and listing its table here is refused.

The table must already have a migration: declare it, generate its migration,
then set the answer.

```ts
// packages/db/src/schemas/app.ts
import { pgTable, serial, text } from "drizzle-orm/pg-core";

export const event = pgTable("event", {
  id: serial("id").primaryKey(),
  body: text("body").notNull(),
});
```

```sh
cd packages/db && bun run db:generate && cd ../..
anbase upgrade db --answer db.appendOnlyTables=event            # dry run: plans the migration
anbase upgrade db --answer db.appendOnlyTables=event --apply    # records the answer, writes <NNNN>_append_only_tables.sql
cd packages/db && bun run db:migrate
```

| Answer | Type | Default | Effect |
|---|---|---|---|
| `db.appendOnlyTables` | empty, or comma-separated table names, each optionally `<schema>.<table>`: lowercase letters, digits and underscores; the table name at most 46 characters: Postgres keeps 63 characters of a name (NAMEDATALEN - 1) and the longest name the guard creates adds `_no_update_delete` (17) | `""` (off) | The tables guarded. A bare name is in `db.appRoleSchema` (default `public`) |
| `db.appendOnlyAllow` | empty, or comma-separated `<table>:<operation>` entries, `<table>` as in `db.appendOnlyTables` and listed there, `<operation>` one of `update`, `delete`, `truncate`; repeat the table for a second operation | `""` (every operation refused) | Operations a guarded table keeps: its guard leaves them alone and, for `update` and `delete`, the app role keeps the grant. Allowing all three is refused (take the table out of `db.appendOnlyTables` instead) |

What `packages/db/drizzle/<NNNN>_append_only_tables.sql` holds, per table not
guarded by an earlier one (written through the project's own `bun run
db:generate --custom`):

```sql
-- anbase:append-only {"tables":["public.event"]}
CREATE OR REPLACE FUNCTION "public"."event_append_only"() RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION '% on %.% is not allowed: the table is append-only', TG_OP, TG_TABLE_SCHEMA, TG_TABLE_NAME
    USING ERRCODE = '42501';
END
$$;
--> statement-breakpoint
CREATE TRIGGER "event_no_update_delete" BEFORE UPDATE OR DELETE ON "public"."event" FOR EACH ROW EXECUTE FUNCTION "public"."event_append_only"();
--> statement-breakpoint
CREATE TRIGGER "event_no_truncate" BEFORE TRUNCATE ON "public"."event" FOR EACH STATEMENT EXECUTE FUNCTION "public"."event_append_only"();
--> statement-breakpoint
REVOKE UPDATE, DELETE ON TABLE "public"."event" FROM "app_user";
```

Its first line records the tables it leaves guarded; never edit it. Checked
on Postgres 14 after `db:migrate`: as the owner, `UPDATE`, `DELETE` and
`TRUNCATE` fail with `UPDATE on public.event is not allowed: the table is
append-only` (SQLSTATE `42501`, the same code a missing grant raises); as
`app_user`, `INSERT` and `SELECT` work and `UPDATE`/`DELETE` fail with
`permission denied for table event`.

| Change | What the next apply writes |
|---|---|
| a table added to the list | a migration guarding only the new table |
| any app-role migration db writes (`db.appRole` turned on, `db.appRoleAccess`, `db.appRoleSchema`, ...) | the same `REVOKE UPDATE, DELETE` for every listed table, at the end of that app-role migration: its `GRANT ... ON ALL TABLES` would otherwise give them back |
| a guarded table removed from the list | refused: lifting the guard is a migration to write by hand |
| a table no migration creates yet | refused, naming the table |
| the audit module's table (`audit.schema`/`audit.tableName`) | refused: the audit module already guards it |
| the rate-limit module's table, with `rate-limit.storage=database` | refused: its rows are updated on every request |
| a guarded table a later migration dropped or renamed (it is no longer in drizzle-kit's newest snapshot) | may leave the list, or stay on it with nothing written; later app-role migrations no longer revoke on it |
| that table created again by a later migration, listed | a new migration guards it again (dropping a table drops its triggers; the function is `CREATE OR REPLACE`d) |
| `db.appendOnlyAllow` for a table not yet guarded, in the same command that lists it | its migration leaves those operations alone (below) |
| `db.appendOnlyAllow` changed for a table an earlier migration guarded | refused: changing a guard is a migration to write by hand |

Keeping an operation, e.g. `DELETE` for a retention job that prunes old
rows:

```sh
anbase upgrade db --answer db.appendOnlyTables=event \
  --answer db.appendOnlyAllow=event:delete --apply
```

writes a row trigger for `UPDATE` only (`"event_no_update" BEFORE UPDATE`),
the `TRUNCATE` trigger, and `REVOKE UPDATE ON TABLE "public"."event" FROM
"app_user";`, and records the operation in the header:
`-- anbase:append-only {"tables":["public.event"],"allowed":{"public.event":["delete"]}}`.
Later app-role migrations revoke only what the table refuses. Once any
table uses `db.appendOnlyAllow`, every machine and CI job must run an
`@anbase/cli` that knows it (`db` module 0.10.0 or later): an older one
ignores the answer and its next app-role migration revokes `DELETE` again.
With `update`
and `delete` both allowed there is no row trigger and no revoke; only
`TRUNCATE` is refused. The allowed set is fixed by the migration that first
guards the table; decide it in the same command that lists the table.

A refused change fails the dry run and `--apply` alike, before anything is
recorded:

```text
error db: appendOnlyTables lists public.event, which no migration creates yet: declare the table in packages/db/src/schemas, run bun run db:generate, then set the answer again.
```

Gotchas:

- Whether the table exists is read from drizzle-kit's newest snapshot
  (`packages/db/drizzle/meta/<NNNN>_snapshot.json`): run `bun run
  db:generate` for the table before setting the answer, and never delete the
  snapshots.
- Changing `db.appRoleSchema` moves where bare names point, so a guarded bare
  name reads as removed and is refused: write the table as `<schema>.<table>`
  with its old schema in the same command.
- As with the audit log, the owner can still `ALTER TABLE ... DISABLE
  TRIGGER` or drop the table, and `session_replication_role = replica`
  skips the triggers: the guard holds against the runtime role and against
  mistakes, so migrate as the owner and run the app as `db.appRole`.
- A foreign key from an append-only table to a parent table with `ON
  DELETE CASCADE`, `ON DELETE SET NULL` or `ON UPDATE CASCADE` (drizzle's
  `references(() => parent.id, { onDelete: "cascade" })`) turns a delete or
  update of the parent row into a `DELETE` or `UPDATE` of append-only rows,
  which the triggers refuse, so the parent's change fails too;
  `TRUNCATE parent CASCADE` fails the same way. Use `RESTRICT` or `NO ACTION`
  (drizzle's default) on every reference an append-only table holds.
- A row that genuinely needs correcting takes a custom migration that
  disables `<table>_no_update_delete` around the `UPDATE` and enables it
  again, run as the owner.

### Audit log

Use `audit` when every write must leave one audit row (who did what to which
record, from which surface) and nobody, the application included, may change
or delete those rows. It wires `@anbase/audit` (see the `anbase-audit` skill)
into the project and makes the table append-only in the database. Without it,
a project declares the table and calls `createAuditPort` itself, and
append-only stays a convention the runtime role can break.

```sh
anbase init app --preset api --answer db.appRole=app_user
cd app && anbase add audit
cp .env.example .env    # then set AUDIT_CURSOR_KEY=$(openssl rand -base64 32)
docker compose up -d --wait postgres
cd packages/db && bun run db:migrate
```

Record events inside the transaction that makes the change, so the row
commits or rolls back with it:

```ts
import { auditedTransaction, auditLog } from "./lib/audit";

await auditedTransaction(async (tx, record) => {
  await tx.update(documents).set(input).where(eq(documents.id, input.id));
  await record({
    action: "document.updated",
    actor: { kind: "user", id: userId },
    targets: [{ kind: "document", id: input.id }],
    scopeId: accountId,
    surface: "http",
    requestId,
    metadata: { fields: ["title"] },
  });
});

const page = await auditLog().list({ scopeId: accountId, limit: 50 });
```

Tested end to end on Postgres 17: as the owner, `UPDATE`, `DELETE` and
`TRUNCATE` on the table fail with `UPDATE on public.audit_events is not
allowed: the audit log is append-only` (SQLSTATE `42501`); as `app_user`,
`INSERT` and `SELECT` work and `UPDATE`, `DELETE`, `TRUNCATE` fail with
`permission denied for table audit_events`; an event recorded in a
transaction that throws is not stored; `token` in metadata is listed as
`"[redacted]"`.

| Answer | Type | Default | Effect |
|---|---|---|---|
| `audit.tableName` | lowercase identifier, at most 37 characters (so every index name fits Postgres's 63) | `audit_events` | The table, and the prefix of its indexes, triggers and trigger function |
| `audit.scopeColumn` | lowercase identifier, not one of the table's own columns | `scope_id` | The column the log is listed by, e.g. `account_id`; `scopeId` in the port |
| `audit.schema` | empty or a lowercase identifier, not `pg_*` | `""` (search path) | A schema of its own; the schema file exports the `pgSchema` so drizzle-kit writes `CREATE SCHEMA`, and with `db.appRole` the role gets `USAGE` on it |
| `audit.metadataMaxBytes` | integer 1-1048576 | `16384` | `metadataMaxBytes` passed to `createAuditPort` |
| `audit.maxPageSize` | integer 1-100 | `100` | `options.maxPageSize`: the largest page `list` returns |
| `audit.redactKeys` | empty or comma-separated keys | `""` | Keys redacted on top of the package's defaults |
| `audit.surfaces` | comma-separated lowercase words | `http` | The generated `AUDIT_SURFACES` set; `AppAuditEvent.surface` is typed from it. Ignored while `setsFrom` is set |
| `audit.actorKinds` | comma-separated lowercase words | `user,system` | The generated `AUDIT_ACTOR_KINDS` set; `AppAuditEvent.actor.kind` is typed from it. Ignored while `setsFrom` is set |
| `audit.sessionActorKind` | one of `actorKinds`; with `setsFrom`, any lowercase word, checked by TypeScript | `user` | The kind `sessionActor` gives a signed-in user (with `auth`). With `setsFrom` the file writes `kind: "<kind>" satisfies AuditActorKind`, so a kind outside the project's set fails `tsc` |
| `audit.recordOrganizations` | boolean | `true` | With `auth.organizations`, one audit row per organization change made through better-auth, the server-only `addMember` and the sign-up personal organization included (see the `anbase-auth` skill's "Audit rows for organization changes"). Upgrading a project that has both modules turns it on |
| `audit.organizationActions` | empty, or comma list of `<action>=<name>` over `organization.created`, `organization.updated`, `organization.deleted`, `member.invited`, `member.joined`, `member.added`, `member.removed`, `member.role_changed`, `member.left`, `invitation.rejected`, `invitation.cancelled` | empty (those names) | Renames the recorded actions; names stay distinct |
| `audit.organizationTargets` | empty, or comma list of `<target>=<name>` over `organization`, `member`, `invitation` | empty (those names) | Since audit 0.5.0: renames the audited row's recorded `targets[].kind` (what changed - the organization itself, a member, or an invitation); names stay distinct. Which target each endpoint touches never changes, only the name it is recorded under |
| `audit.organizationActionsOff` | empty, or comma-separated action ids from the same set | empty (every action recorded) | Since audit 0.4.0: drops the named actions' own endpoints from the generated `AUDITED_PATHS` (path-based actions) and `AUDITED_OPERATIONS` (`member.added`, matched by operation id, has no path), so that action writes no audit row at all (it still runs; `organizationActions` and `ORGANIZATION_AUDIT_ACTIONS` still name the action, just unwired). Turning off `organization.created` also makes `auditPersonalOrganization` a no-op |
| `audit.organizationAuditFailure` | `log` or `fail` | `log` | A failed organization audit write: `log` keeps the caller's success and logs it through `@anbase/logger`; `fail` answers 500 (the change is already stored either way) |
| `audit.serverActorKind` | one of `actorKinds`; with `setsFrom`, any lowercase word, checked by TypeScript | `system` | The actor kind of an organization change made server-side without a session |
| `audit.serverActorId` | 1-64 of `A-Za-z0-9._:-` | `server` | The actor id of an organization change made server-side without a session |
| `audit.authSurface` | one of `surfaces`; with `setsFrom`, any lowercase word, checked by TypeScript | the first of `surfaces`; required with `setsFrom` | The surface organization changes made through better-auth are recorded under |
| `audit.cursorKeyEnv` | env var name | `AUDIT_CURSOR_KEY` | The variable the 32-byte base64 cursor key is read from |
| `audit.setsFrom` | empty, or `<module>#<surfaces export>,<actor kinds export>`: `<module>` a package (`@acme/shared/host/constants`), relative (`./x`, from `apps/backend/src/lib/audit.ts`) or `#imports` specifier; two different JavaScript identifiers | `""` (generate the sets) | `audit.ts` imports the project's own `as const` arrays and re-exports them as `AUDIT_SURFACES` and `AUDIT_ACTOR_KINDS` (with `AuditSurface`, `AuditActorKind` derived from them) instead of declaring its own; `surfaces` and `actorKinds` are ignored |
| `audit.scopeRequired` | boolean | `false` | The schema file passes `scopeRequired: true` to `createAuditTable`, so the scope column is `NOT NULL`, and `AppAuditEvent` requires `scopeId: string`. Needs `@anbase/audit` 0.2.0 |

What lands on disk:

- `packages/db/src/schemas/audit.ts`: `export const auditEvents =
  createAuditTable({ tableName, scopeColumn, schema, scopeRequired })`
  (`scopeRequired: true` only when the answer is on), and `export * from
  "./audit"` in the schemas barrel. `@anbase/audit` is added to `packages/db`.
- `apps/backend/src/lib/audit.ts` (the project's file after it is written):
  the cursor key read through `loadEnv`, `AUDIT_SURFACES` and
  `AUDIT_ACTOR_KINDS` (declared from the answers, or with `setsFrom`
  imported from the project and re-exported under those names),
  `AppAuditEvent` (`scopeId: string` with `scopeRequired`), `auditLog()` (a port on
  `database.db`, built per call so a Worker request uses its own client) and
  `auditedTransaction(work)`. Nothing imports it until the project does.
- `<cursorKeyEnv>=` in `.env.example`, required. The backend fails at
  startup on an empty or wrong-length key once something imports the file.
  With `turborepo` applied, the variable is declared on turbo's `test`
  task (`passThroughEnv`), so CI's value reaches `turbo run test` (see
  "Turborepo task env").
- With `auth`: `apps/backend/src/lib/audit-actor.ts`, `sessionActor(headers)`
  returning `{ kind: <sessionActorKind>, id: session.user.id }` or `null`.
  Written once, so your edits survive a later `auth` or `audit` re-apply;
  `anbase upgrade` merges a changed `sessionActorKind` into it like any
  generated file. Removing `auth` deletes it, since it imports `auth`.
- On a disk apply, through the project's own drizzle-kit:
  `<NNNN>_audit_table.sql` (`bun run db:generate --name=audit_table`, the
  table and its indexes), then `<NNNN>_audit_append_only.sql` (`db:generate
  --custom`) holding a `<table>_append_only()` trigger function, a row-level
  `BEFORE UPDATE OR DELETE` trigger and a statement-level `BEFORE TRUNCATE`
  trigger, and with `db.appRole`: `REVOKE ALL ON TABLE ... FROM <role>` then
  `GRANT SELECT, INSERT`. Its first line, `-- anbase:audit {...}`, records
  what it left in place; never edit it.

Later changes add a migration and never edit one:

| Change | What the next disk apply writes |
|---|---|
| `db.appRole` turned on after `audit` | the role's `REVOKE ALL` and `GRANT SELECT, INSERT` |
| `db.appRole` turned off | `REVOKE ALL ON TABLE` for the old role |
| any app-role migration db writes (`appRoleAccess`, `appRoleSchema`, ...) | the same revoke and grant again, right after it: db's grants on all tables would otherwise re-give `UPDATE`/`DELETE`, or take `INSERT` away with `read` |
| `db.appRole` renamed | refused: turn it off, apply, then set the new name |
| `scopeRequired` turned on | `<NNNN>_audit_scope_required.sql` through `db:generate` (`ALTER COLUMN ... SET NOT NULL`), after the upgrade merged `scopeRequired: true` into the schema file. The dry run and `--apply` warn that `db:migrate` fails while any row has a null scope; count and backfill first (the `anbase-audit` skill's "Turning scopeRequired on later") |
| `scopeRequired` turned off | `<NNNN>_audit_scope_optional.sql` (`DROP NOT NULL`) |
| `tableName`, `schema` or `scopeColumn` | refused: moving an append-only log is a migration to write by hand |

A changed answer is one command, like `db`'s app role. A refused change
(`tableName`, `schema`, `scopeColumn`, a role rename) fails the dry run and
`--apply` alike, before anything is recorded:

```sh
anbase upgrade db --answer db.appRole=app_user --apply   # db's grants, then audit's revoke migration
cd packages/db && bun run db:migrate
```

```sh
anbase upgrade audit --answer audit.scopeRequired=true            # plans the SET NOT NULL migration, warns about null rows
anbase upgrade audit --answer audit.scopeRequired=true --apply
cd packages/db && bun run db:migrate
anbase upgrade audit --answer 'audit.setsFrom=@acme/shared/host/constants#HOST_SURFACES,HOST_ACTOR_KINDS' --apply   # rewrites audit.ts, no migration
```

Gotchas:

- `scopeRequired` on an existing table: anbase cannot see the rows, so it
  only warns (`audit: bun run db:migrate fails if any row of audit_events has
  a null scope_id. Check with SELECT count(*) FROM audit_events WHERE
  scope_id IS NULL before migrating; ...`). Postgres refuses `SET NOT NULL`
  on a column holding a null, and the append-only triggers refuse the
  `UPDATE` that would fill one. The backfill (a custom migration that
  disables `<table>_no_update_delete` around the `UPDATE`) and the recovery
  when `db:migrate` already failed (`bunx drizzle-kit drop` the
  `audit_scope_required` migration, set the answer back to `false`) are in
  the `anbase-audit` skill. Which way the column is migrated is read from
  drizzle-kit's newest snapshot (`meta/<NNNN>_snapshot.json`), so an
  answer the schema file does not declare (an edited file) generates nothing
  and warns: `audit: scopeRequired is true, but db:generate found nothing to
  migrate: packages/db/src/schemas/audit.ts does not declare it yet. ...`.
- `setsFrom` points at a module the backend must be able to import: add the
  shared package to `apps/backend`'s dependencies if it is not there. Both
  exports must be `as const` arrays; a bad answer fails before anything is
  written: `--answer audit.setsFrom takes empty (generate the sets) or
  <module>#<surfaces export>,<actor kinds export>, ... not "<value>".`

- The first apply runs a plain `db:generate`, so any schema change still
  pending in the project lands in the same `<NNNN>_audit_table.sql`. Run
  `bun run db:generate` for your own changes before `anbase add audit`:
  drizzle-kit 0.31 has no dry run, and `drizzle-kit check` only validates
  the snapshots, so anbase cannot detect them beforehand. It reads the
  generated file afterwards and warns when a statement names neither the
  audit table nor its schema: `audit: packages/db/drizzle/0003_audit_table.sql
  also holds 2 statement(s) that are not about audit_events: ...`. The file
  is valid SQL, so if those changes are meant to ship, nothing is needed. To
  split them, before `bun run db:migrate`: in `packages/db`, run
  `bunx drizzle-kit drop` twice, picking `<NNNN>_audit_append_only` and then
  `<NNNN>_audit_table` (drizzle-kit removes each file, its snapshot and its
  journal entry); take your own schema edits out; run
  `anbase add audit --force`; put your edits back and run
  `bun run db:generate` for them.
- A disk apply that fails after drizzle-kit created the empty
  `db:generate --custom` file (for the append-only triggers here, or db's
  app-role grants) leaves it last in the journal, still holding drizzle-kit's
  placeholder. The next apply fills that file instead of adding a second
  one, and warns: `filling <path>, the empty migration an earlier run
  left`. Do not run `db:migrate` in between: drizzle would record the empty
  file as applied, and the SQL written into it later would never run.
- The owner can still `ALTER TABLE ... DISABLE TRIGGER` or drop the table,
  and a superuser (or a role granted `SET` on it) can set
  `session_replication_role = replica`, under which the triggers do not
  fire (postgresql.org/docs/current/runtime-config-client.html); the
  guarantee is against the runtime role and against mistakes. With
  `db.appRole` set the runtime connects as that role (`DATABASE_URL`) and
  migrations run as the owner (`DATABASE_MIGRATION_URL`); keep it that way
  in every environment.
- `anbase remove audit` deletes the schema file, so the next `db:generate`
  writes `DROP TABLE` for the audit table. Delete that statement from the
  migration to keep the history; the trigger function also stays.
- `db.extensionFile=audit` is refused by `db` itself, on `init`, `add` or a
  later re-apply (`db: extensionFile "audit" is already used by generated
  code`): that name is the audit table's file.
- `INSERT` is granted even with `db.appRoleAccess=read`, so a read-only
  runtime can still record reads (exports, views of sensitive records).

### Rate limiting

Use `rate-limit` to put `@anbase/elysia`'s `rateLimitGuard` in front of
routes that need a limit (sign-in, sending email, an expensive endpoint),
with the counts kept where the deployment needs them. It writes one backend
file and, with `storage=database`, the table and its migration. Without it,
a project wires `@anbase/rate-limit` by hand (the `anbase-rate-limit` skill).

```sh
anbase add rate-limit                                            # memory: one process
anbase add rate-limit --answer rate-limit.storage=database       # shared by every instance
cd packages/db && bun run db:migrate                             # database only
```

| Answer | Type | Default | Effect |
|---|---|---|---|
| `rate-limit.storage` | `memory` or `database` | `memory` | `memory`: `memoryRateLimiter`, counts per process, nothing in `packages/db`. `database`: `drizzlePostgresRateLimiter` on one table every instance shares |
| `rate-limit.tableName` | lowercase identifier, at most 48 characters (the index name `<table>_expires_at_idx` fits Postgres's 63) | `rate_limits` | the table, with `storage=database` |
| `rate-limit.schema` | empty or a lowercase identifier, not `pg_*` | `""` (search path) | a schema of its own; the schema file exports the `pgSchema` so drizzle-kit writes `CREATE SCHEMA` |

What lands on disk:

| File | Owner | Content |
|---|---|---|
| `apps/backend/src/lib/rate-limit.ts` | anbase, rewritten while unedited when `storage` changes | `RateLimiterOptions` (`limit`, `windowMs`, `keyPrefix?`), `rateLimiter(options)`, `rateLimitPlugin(options, guard?)`; with `database` also `pruneRateLimits()` |
| `packages/db/src/schemas/rate-limit.ts` | anbase while unedited (`database` only): `anbase upgrade` merges template changes into it, switching `storage` to `memory` deletes it, and an edited copy is kept | `export const rateLimits = createRateLimitTable({ tableName })`, and `export * from "./rate-limit"` in the schemas barrel |
| `packages/db/drizzle/<NNNN>_rate_limit_table.sql` | drizzle-kit (`database` only) | `CREATE TABLE "rate_limits"` (`key` primary key, `count`, `window_start`, `expires_at`) and `rate_limits_expires_at_idx` |
| `package.json` | - | `@anbase/rate-limit` in `apps/backend` (and `packages/db` with `database`); `@anbase/elysia`; with `database` also the db package, `@anbase/db` and `drizzle-orm` in `apps/backend` |

Mount one plugin per limit, each on its own Elysia instance, and opt a
route in with `rateLimit: { key, subject }`:

```ts
// apps/backend/src/routes/app.ts
import { Elysia } from "elysia";
import { rateLimitPlugin } from "../lib/rate-limit";

export const appRoutes = new Elysia({ name: "appRoutes" })
  .use(rateLimitPlugin({ limit: 5, windowMs: 60_000, keyPrefix: "sign-in:" }))
  .post("/sign-in", () => ({ ok: true }), {
    rateLimit: { key: "sign-in", subject: { by: "caller" } },
  });
```

Checked against Postgres 14 with `storage=database`: three requests to a
`limit: 2` route answered 200, 200, 429, the row key was
`<keyPrefix><key>:<caller>`, and `pruneRateLimits()` deleted an ended
window's row.

Prune on a schedule, or the table keeps one row per key ever seen: call
`pruneRateLimits()` from a durable job with a cron trigger
(`@anbase/durable`, listed in `backend-workers.workflowSchedules` on
Workers) or any scheduler the project runs. The module does not schedule
it.

| Change | What the next apply does |
|---|---|
| `memory` to `database` | writes the schema file and its export, runs `db:generate`, rewrites an unedited lib |
| `database` to `memory` | deletes the unedited schema file and its export, rewrites an unedited lib, and warns `DATA_KEPT`: the next `bun run db:generate` writes `DROP TABLE` for it |
| `tableName` or `schema` of a migrated table | refused before anything is written or recorded (`anbase upgrade`, dry run or `--apply`: `UPGRADE_REFUSED`; `anbase add rate-limit --force`: `RENDER_REFUSED`): drizzle-kit would ask whether the table was renamed. Switch to `memory`, `bun run db:generate`, then set the new name with `database` |

Adopting it in an existing project: `anbase add rate-limit [--answer
rate-limit.storage=database]`, then `bun run db:migrate` in `packages/db`.
No env var or secret: the limiter uses `DATABASE_URL` through the db
package. In a managed project, `anbase upgrade rate-limit --answer
rate-limit.storage=database --apply` renders the files and runs
`db:generate` after them; a create-once project changes it with `anbase
add rate-limit --force --answer rate-limit.storage=<storage>`.

Gotchas:

- `storage=memory` on a backend Worker enforces nothing: each isolate
  counts alone. The module warns `RATE_LIMIT_PER_ISOLATE` when
  `backend-workers` is applied (before or after it); use `database`.
- `keyPrefix` keeps limiters apart in the shared table; give each
  `rateLimitPlugin` its own. Memory limiters never share counts, so it does
  nothing there.
- Two `rateLimitPlugin`s mounted on one Elysia instance share the later
  limiter (the macro registers by name); mount each on its own instance.
- The table is not better-auth's `rateLimit` table (`auth.rateLimitStorage`),
  and the export is `rateLimits`, not `rateLimit`; never point one at the
  other.
- `db.appendOnlyTables` naming the table is refused both ways: by `db`
  (`the rate-limit module's table`) and by `rate-limit`, before anything is
  written (`db.appendOnlyTables lists public.rate_limits, the rate-limit
  table`).
- The first `db:generate` also picks up any schema change already pending
  in the project; the module warns `MIGRATION_REVIEW` naming the file when
  a statement is not about the table. Run `bun run db:generate` for your
  own changes first.
- Every admit is one write to Postgres with `database`; see the
  `anbase-rate-limit` skill for key length limits and the error a lost
  connection throws.

### Terraform

`anbase add terraform` writes the project's Terraform tree; the
`anbase-terraform` skill has every answer, the first-apply commands you run,
the scripts and the gotchas. In short:

```sh
anbase add terraform --answer terraform.environments=dev,prd --answer terraform.region=neon:aws-eu-central-1,r2:weur
anbase upgrade terraform --answer terraform.environments=dev,stg,prd --apply   # later changes go through upgrade
```

| Answer | Default | Effect |
|---|---|---|
| `dir`, `envsDir` | `infra/terraform`, `envs` | where the tree and its environment roots live |
| `environments` | `dev,prd` | one root per environment |
| `topLevelEnvironment` | none | the root that owns the top-level Workers and feeds the bare binding answers |
| `stateBackend` | `r2` | `r2`, `s3` (existing bucket) or `local` |
| `stateBucket`, `stateKeyPrefix` | `<namePrefix>-tfstate`, none | state bucket and key prefix |
| `stateScope`, `retainedState` | `shared`, none | `<env>:environment` gives a root a state bucket and keys of its own (r2); `retainedState` lists own buckets that left bootstrap, kept with a `removed` block |
| `edge`, `database` | `cloudflare`, `neon` | or `none`; both `none` is refused |
| `region` | none | `neon:<id>`, `r2:<location>`, `state:<region>`, each also `<target>:<env>:<region>` |
| `namePrefix` | the app name | prefix of every resource name |
| `tokens` | the jobs the roots use, plus `plan` and `deploy` | the token jobs bootstrap issues; `<job>:<env>` per environment, for the CI jobs and the jobs a root uses |
| `extraTokens`, `tokenPolicies` | none, none | tokens for resources the project manages itself (DNS, routes, email), and permission groups added to any token, on the account, a zone or one R2 bucket (`<job>:bucket:<bucket>:<group>`, whose S3 key pair `bin/write-token-keys` writes) |
| `imports`, `bootstrapImports` | none, none | resources that already exist, adopted through `import` blocks the next plan lists |
| `extraRoots` | none | roots the project keeps by hand, which CI plans and applies |
| `keysDir`, `keysPrefix`, `rootTokenFile` | `~/.keys`, the app name in capitals then `_`, `~/.CLOUDFLARE_ROOT_API_TOKEN` | where the scripts read and write credentials |
| `terraformBinary` | `terraform` | the command the scripts run, e.g. `tofu` |
| `appRole` | `db.appRole` | the role Terraform creates and Hyperdrive connects as |
| `terraformVersion`, `providerVersions`, `providerSources` | `>= 1.11`, each adapter's provider defaults | version constraints and provider sources, per provider |
| `postgresVersion`, `neonOrgId`, `neonProjectName`, `neonDatabaseName`, `neonBranchName`, `neonOwnerRole`, `neonComputeUnits`, `neonHistoryRetentionSeconds` | `17`, none, `<namePrefix>-<env>`, `db.database`, the environment, `<database>_owner`, Neon's, Neon's | the Neon projects; `neonProjectName` takes `<env>:<name>`, `neonDatabaseName` and `neonBranchName` a bare value plus `<env>:<value>` |
| `preventDestroy`, `hyperdriveCaching` | `true`, `false` | per environment (`preventDestroy` also `state:<value>`): lifecycle guard on projects and buckets, Hyperdrive cache |
| `r2BucketSuffix` | `files` | derived bucket name suffix; `storage.r2Buckets` names win |
| `r2Buckets`, `r2Cors`, `r2CorsHeaders`, `r2CorsExposeHeaders`, `r2CorsMaxAge`, `r2Lifecycle`, `r2MultipartAbortDays` | none, except `r2MultipartAbortDays` `7` | buckets a root creates for any backend (`<env>:<bucket>[:<location>[:<jurisdiction>]]`), and for those or the root's storage bucket: CORS rules (`;`-separated `<env>:<bucket>:<methods>:<origins>`), allowed and exposed headers, preflight max age, lifecycle deletes (`<env>:<bucket>:<prefix>:<days>`) and the multipart abort age |
| `retained`, `release` | none | `<env>:<part>` (one `workers/<name>` per Worker) that left a root: kept provider configuration plus a `removed` block, which leaves the resources in place (`destroy = false`) unless `release` names them or the environment is unguarded |

A file the project edited is never rewritten, a root the answers stop
generating is left in place with the shared modules and scripts it uses
(its state may hold live resources), a part whose resources leave a root
is let go through a `removed` block (no destroy while guarded) recorded in
`terraform.retained` (`anbase upgrade` refuses the change otherwise), and state, lock files and
`.terraform/` are never touched.

### GitHub Actions

`anbase add github-actions` writes the project's workflows; the
`anbase-github-actions` skill has every answer, the `setup-ci`
command you run, the secrets it sets and the gotchas. In short:

```sh
anbase add github-actions --answer github-actions.applyReviewers=octocat
bash .github/bin/setup-ci                                                       # you: environments, secrets, variables through gh
anbase upgrade github-actions --answer github-actions.runner=ubuntu-22.04 --apply   # later changes go through upgrade
```

| Answer | Default | Effect |
|---|---|---|
| `workflows` | the ones the modules present support | any of `ci`, `tf-plan`, `tf-apply`, `deploy` |
| `workflowPrefix`, `workflowNames` | none | file and workflow names |
| `provider` | `github` | the CI provider |
| `branches`, `deployBranch`, `applyBranch` | `main`, the first branch, the first branch | push triggers; the only branch deploys and applies run from |
| `runner`, `jobRunners`, `bunVersion`, `terraformVersion`, `tofuVersion` | `ubuntu-24.04`, none, `packageManager`, the pinned Terraform and OpenTofu releases | toolchain; `jobRunners` takes `<job>:<label>` or `deploy.<env>:<label>`; the CLI `terraform.terraformBinary` names must meet `terraform.terraformVersion` |
| `actionlint`, `checks`, `postgresImage` | `true`, the root scripts present, compose's image at `terraform.postgresVersion` | what ci runs |
| `timeoutMinutes`, `jobTimeouts` | `20`, none | job timeouts; `jobTimeouts` takes `<job>:<minutes>` or `deploy.<env>:<minutes>` |
| `applyMode`, `planRetentionDays` | `replan`, `3` | `saved`: tf-apply applies the encrypted plan a tf-plan run saved, kept that many days |
| `ciEnv` | none | test values ci's checks job sets (`audit`'s cursor key gets one by itself) |
| `deployWorkerVars`, `deployWorkerSecrets` | none, none | Worker variables (`--var`) and secrets (`--secrets-file`) each deploy sets, from GitHub, a Terraform output, the keys dir or a value |
| `driftCheck`, `planPaths` | `false`, none | tf-plan checks the recorded Hyperdrive ids and buckets match its root; more tf-plan path filters |
| `deployEnvironments`, `deployOnPush` | every environment a Workers module lists (else `dev`), each job releasing only the modules that list it; the first one | deploy jobs and which a push releases |
| `deployGateVariable`, `deployEnvironment`, `applyEnvironment` | `DEPLOY_{ENV}_ENABLED`, `{env}`, `terraform-{env}` | gate variable and GitHub environment names; `<env>:<value>` overrides one (`<env>:none` drops a gate) |
| `deployReviewers`, `applyReviewers` | none | required reviewers `setup-ci` sets: a login or `team:<slug>`, bare for every environment or `<env>:<reviewer>` |
| `deployVariables`, `deploySecrets`, `migrate` | `client:NEXT_PUBLIC_API_URL` with cloudflare-workers, none, `true` | what each deploy step gets, scoped by `<env>:`, `<target>:` or `<env>.<target>:`; `migrate` takes `<env>:false` |
| `registryTokenSecrets` | `TF_TOKEN_<HOST>` | the secret per private provider registry host `terraform.providerSources` uses |
| `secretPrefix`, `secretNames`, `variableNames` | none, none, none | secret and variable names, `<env>:<default>:<name>` for one environment; none may start with `GITHUB_` |
| `setupScript` | the provider's own, `.github/bin/setup-ci` | where the gh script goes |
| `projectPath` | none, the project is the repository root | the project's directory in a larger repository: steps run from it, paths start with it, and `sync-workflows` copies the workflows to the root's `.github/workflows` |

### Workers answers

`cloudflare-workers` and `backend-workers` take the same Worker answers:

- `workerName` - default `<app>-client` / `<app>-backend`; lowercase
  letters, digits and inner dashes, at most 63 characters. Every
  `<name>-<env>` wrangler would deploy is checked too.
- `environments` - e.g. `dev,prd`; one `env.<e>` block each, repeating the
  bindings wrangler does not inherit, with service Workers renamed
  `<worker>-<env>`. Default none.
- `workersDev` / `previewUrls` - `workers_dev` / `preview_urls`. The client
  leaves both unset by default (wrangler decides); the backend always
  writes them, `false` by default.
- `compatibilityDate` - default the installed `workerd`'s date. At or after
  `2026-08-04` no flag is written; an older date gets `nodejs_compat`.
- `observability` / `observabilitySampling` - Workers Logs; see "Workers
  Logs" below.
- `deployScripts` - with `environments`, split per environment; see
  "Per-environment release scripts" below.
- `topLevelRelease` - boolean, default `false`. With `environments`, keeps
  the bare release scripts releasing the top-level Worker next to each
  `<script>:<env>`, instead of failing. Use it when the top level is one of
  the Workers you deploy (production at the top level, `env.stg` beside
  it). No effect without `environments`.
- `buildOutdir` (`backend-workers` only) - where `build:worker` writes the
  bundle, relative to `apps/backend`: letters, digits, `. _ -` separated by
  `/`, no `.` or `..` segment. Default `dist`. A directory with no `dist`
  segment is added to `apps/backend/.gitignore` (`/<buildOutdir>/`); the
  root `.gitignore` already covers any `dist` directory.
- `buildOutdirPerEnvironment` (`backend-workers` only) - boolean, default
  `true`: each `build:worker:<env>` writes `<buildOutdir>/<env>`. `false`
  writes every environment's build to `<buildOutdir>`, as `backend-workers`
  0.2.0 did; a project recorded before 0.3.0 keeps `false` (see "Answers a
  module added later").

#### Per-environment release scripts

With `environments` empty (the default) the release scripts target the
top-level Worker, unchanged. Once it lists environments, wrangler deploys
`env.<e>` as its own Worker, `<workerName>-<e>`
([Cloudflare: environments](https://developers.cloudflare.com/workers/wrangler/environments/)),
and by default the top-level Worker is one nothing else manages. So each
release script is generated once per environment and the bare one fails
instead of deploying, unless `topLevelRelease` is `true`:

| Module | `deployScripts` | Per environment | Bare script | Bare script with `topLevelRelease=true` |
|---|---|---|---|---|
| `backend-workers` | `true` | `deploy:<env>` = `wrangler deploy --env <env> --experimental-provision=false`; `upload:<env>` = `wrangler versions upload --env <env> --experimental-provision=false` | `deploy`, `upload` fail | `wrangler deploy --experimental-provision=false`, `wrangler versions upload --experimental-provision=false` |
| `backend-workers` | `false` | `build:worker:<env>` = `wrangler deploy --dry-run --outdir <buildOutdir>/<env> --env <env> --experimental-provision=false` (`--outdir <buildOutdir>` with `buildOutdirPerEnvironment=false`) | `build:worker` fails | `wrangler deploy --dry-run --outdir <buildOutdir> --experimental-provision=false` |
| `cloudflare-workers` | `true` | `deploy:<env>` = `opennextjs-cloudflare build --env <env> && opennextjs-cloudflare deploy --env <env> --experimental-provision=false`; `upload:<env>` likewise with `upload` | `deploy`, `upload` fail | `opennextjs-cloudflare build && opennextjs-cloudflare deploy --experimental-provision=false`, `upload` likewise |
| `cloudflare-workers` | `false` | `build:worker:<env>` = `opennextjs-cloudflare build --env <env>` | `build:worker` fails | `opennextjs-cloudflare build` |

A production-at-the-top-level backend:

```sh
anbase add backend-workers --answer backend-workers.environments=stg \
  --answer backend-workers.topLevelRelease=true
cd apps/backend
bun run deploy       # deploys <workerName>, the top-level config
bun run deploy:stg   # deploys <workerName>-stg with env.stg's bindings
```

The bare script is `echo "<script> targets one wrangler environment, run
<script>:dev or <script>:prd" 1>&2 && exit 1`: `echo` and `exit` are builtins
of both the Bun Shell `bun run` uses on Windows and the `sh` it uses
elsewhere, so it fails the same way everywhere:

```sh
$ bun run deploy
deploy targets one wrangler environment, run deploy:dev or deploy:prd
error: script "deploy" exited with code 1
$ bun run deploy:dev   # deploys <workerName>-dev with env.dev's bindings
```

`dev:worker`, `preview` and `cf-typegen` stay as they are: they run
locally against the top-level config. On the backend each
`build:worker:<env>` writes its own `<buildOutdir>/<env>` (wrangler creates
the directory; checked with wrangler 4.141), so builds run side by side or
in one CI job keep every bundle. With `topLevelRelease`, the bare
`build:worker` writes the top-level Worker to `<buildOutdir>` itself, so
`<buildOutdir>` holds `worker.js` next to the `<env>` directories: wrangler
writes only its own files there and does not clear the directory, so
neither build removes the other's (checked with wrangler 4.141, running
the top-level build after the environment ones). The top-level bundle
stays at `<buildOutdir>/worker.js` whether or not environments exist, which
is why it is not moved into a directory of its own; a step that uploads
the whole `<buildOutdir>` (not `worker.js`) picks up the environment
directories too, so point it at the file. On the client every
`build:worker:<env>` writes OpenNext's `.open-next`
(`opennextjs-cloudflare build` has no output-directory option), so consume
each client build before running the next one. Upgrading a backend
generated by `backend-workers` 0.2.0 keeps its `build:worker:<env>` scripts
on `--outdir dist` (`buildOutdirPerEnvironment` is recorded `false`); pass
`--answer backend-workers.buildOutdirPerEnvironment=true` to move them to
`dist/<env>`, and point whatever reads the bundle at the new directory.

A release script still equal to what anbase generated for the environments
it listed (the recorded `environments` or the new ones) follows the answers
when the module is re-applied: it is rewritten, and it is removed once the
answers stop producing it - an environment dropped (`dev,prd` to none, or
`dev` to `stg`) or `deployScripts` switched, so no `deploy:dev` is left
behind to deploy a `<workerName>-dev` Worker nothing manages (wrangler only
warns on an `--env` with no `env` block). `anbase upgrade` removes them the
same way while `package.json` still has them as last rendered. `anbase
remove` removes the scripts of the recorded environments and the bare ones.
A script the project edited is kept, and so is a script for an environment
anbase never listed (a hand-written `deploy:qa`), even when its text is
exactly what anbase would generate. The bare scripts, including an edited
failing one, are treated the same way: only the exact generated text is
anbase's. When a re-apply keeps an edited script where anbase would write
another one (for example an edited bare `deploy` once `environments` is
set), it warns: `apps/backend/package.json: "deploy" is your own and was
kept; anbase generates ... for it`.

#### Workers Logs

| Answer | Type | Default | Effect |
|---|---|---|---|
| `observability` | a bare `true`/`false` and/or `<env>:true`/`<env>:false`, comma-separated; empty means the default | `true` for a new project (see below for one recorded before `cloudflare-workers` 0.5.0) | the bare value (`true` when the answer is empty or only has overrides) writes `"observability": { "enabled": <value> }` at the top level; environments inherit it (wrangler reads `observability` as inheritable). `<env>:<value>` overrides one environment, e.g. `true,dev:false` keeps logs on in `prd` and off in `dev`. `false` writes `enabled: false`, which a deploy applies. A project recorded with the old boolean form (`true`/`false`) keeps working |
| `observabilitySampling` | `<rate>` and/or `<env>:<rate>`, comma-separated, each rate `0` to `1` | none | a bare `<rate>` sets the top-level `head_sampling_rate`, which environments inherit; `<env>:<rate>` overrides one environment. Rejected for any Worker whose `observability` resolves to `false` |

An environment named in either answer gets its own `observability` block,
written whole, with `enabled` set to that environment's value and
`head_sampling_rate` set to its rate (else the top-level rate while
enabled), because wrangler
takes an environment's block in place of the top-level one rather than
merging them. Each `<env>` must be one of the module's `environments`.

Why the key is always written: when `wrangler.jsonc` has no `observability`
key, `wrangler deploy` sends `{ "enabled": false }` to an existing Worker,
turning off Workers Logs that were on. New projects record `true`.

A project whose `cloudflare-workers` answers were recorded before 0.5.0 has
no `observability` answer, and its deploys have been sending `enabled:
false`. Workers Logs are billed, so upgrading it does not turn them on:
the upgrade renders `"observability": { "enabled": false }`, and `--apply`
records `cloudflare-workers.observability=false` (see "Answers a module
added later"). The plan says so, only when the manifest records the module
below 0.5.0 without the answer:

```text
recorded Answers added since this project's module versions, kept at what it rendered with (--apply records them):
  cloudflare-workers.observability=false  recorded before cloudflare-workers 0.5.0; --answer cloudflare-workers.observability=<value> changes it
```

To turn them on in the same upgrade:

```sh
anbase upgrade cloudflare-workers --answer cloudflare-workers.observability=true --apply
```

`backend-workers` has written `enabled: true` since its first release, so
a backend without the answer keeps `true`. `anbase init` and `anbase add`
record `observability` for every new project (the declared default,
`true`), so only answers recorded before the answer existed lack it;
`anbase upgrade` and `anbase add cloudflare-workers --force` fill `false`
for those, and anything else without the key renders the default, `true`.
An `observabilitySampling` rate
on a Worker whose logs are off is refused with the fix,
`--answer <module>.observability=true`.

```sh
anbase upgrade backend-workers \
  --answer backend-workers.observabilitySampling=1,prd:0.1 --apply
```

writes `"observability": { "enabled": true, "head_sampling_rate": 1 }` at the
top level and `"observability": { "enabled": true, "head_sampling_rate": 0.1 }`
in `env.prd`.

- The top-level `head_sampling_rate` is anbase's only while
  `observabilitySampling` has a bare rate. Without one, a rate the project
  set by hand stays on every re-apply. Clearing the answer leaves the last
  rate anbase wrote on a re-apply; `anbase upgrade` removes it while the
  file still matches its last render. Other keys the project adds inside
  `observability` (`logs`, `traces`, `redact_query_string`) are kept.
- On `backend-workers`, an environment the answers do not override keeps
  whatever `observability` block the project wrote there, untouched. Once
  an answer names that environment, anbase writes its `enabled` and
  `head_sampling_rate` (the project's other keys in the block stay).
  Dropping the override later hands the block back to the project: a
  re-apply keeps it as last written, and `anbase upgrade` removes what
  anbase wrote while the file still matches its last render.
- On `cloudflare-workers`, `wrangler.jsonc` is written once, when the
  module is first applied. Later changes to these answers reach it only
  through `anbase upgrade`, which compares it with a fresh render; re-running
  `anbase add cloudflare-workers --force` leaves an existing file alone.

Adopting in an existing project with environments:

```sh
anbase upgrade backend-workers cloudflare-workers          # review the plan
anbase upgrade backend-workers cloudflare-workers --apply
cd apps/backend && bun run deploy:dev                      # was: bun run deploy
```

The upgrade rewrites `deploy`/`upload` (or `build:worker`) in each app's
`package.json` while they are still as generated, and adds the `:<env>`
scripts; CI jobs and docs that call the bare script must switch to the
`:<env>` one. On the client, the upgrade writes `"observability": {
"enabled": false }` and records it, which keeps the Workers Logs setting its
deploys already had; add `--answer cloudflare-workers.observability=true`
(or `true,dev:false`) to turn them on. If the upgrade reports
`apps/client/wrangler.jsonc` as a conflict (the project edited it), settle
it as the report says, or add the `observability` block by hand.

Changed defaults when upgrading a backend from `backend-workers` 0.2.0:

| What | 0.2.0 | 0.3.0 | Kept for a 0.2.0 project? |
|---|---|---|---|
| Indent of a newly written `apps/backend/wrangler.jsonc` | tab | 2 spaces (the edit layer's default, and what biome writes) | an existing file keeps its own indentation when `add`/`--force` edits it; a project with the `biome` module already has 2 spaces, since biome formats `.jsonc` (`json.formatter.indentStyle: space`). A project without biome that kept tabs sets `upgrade.files["apps/backend/wrangler.jsonc"].layout.indent` to `"\t"` (see "Per-file format and layout"), so module writes and the upgrade render use tabs too |
| `build:worker:<env>` output | `dist` for every environment | `<buildOutdir>/<env>` | yes: `anbase upgrade` and `add --force` record `buildOutdirPerEnvironment=false`; pass `--answer backend-workers.buildOutdirPerEnvironment=true` to move |
| Rewrite of an edited `wrangler.jsonc` | whole file, comments dropped, project keys moved after `$schema` | key by key, comments and order kept | yes, nothing to do |

Binding answers on `db`, `storage` and `email` feed the backend Worker:

- `db.hyperdriveBinding` (default `HYPERDRIVE`), `db.hyperdriveIds`
  (32-hex Hyperdrive ids).
- `storage.r2Binding` (default `BUCKET`), `storage.r2Buckets` (existing
  bucket names; a bucket the account lacks fails the deploy, whose scripts
  turn provisioning off).
- `storage.r2Jurisdiction` (default unset): `eu`, `fedramp` or `us`; a bare
  value for every Worker, `<env>:<jurisdiction>` for one environment.
- `email.sendEmailBinding` (default none) and its address answers: see
  "Email" below.
- Format: `<env>:<value>` per `backend-workers` environment, plus at most
  one bare `<value>` for the top-level Worker. Once any value is given,
  every environment needs one. Checked when the module is applied, when
  `backend-workers` wires it, and when the bindings are generated.
- Binding names are letters, digits and underscores, not starting with a
  digit, and never `__proto__`, `constructor` or `prototype`.
- `db` warns when it wires the Worker without `hyperdriveIds`: each request
  then opens a direct Postgres connection.
- anbase owns one `hyperdrive` entry and one `r2_buckets` entry, by
  `binding`: the ones named by `db.hyperdriveBinding` and
  `storage.r2Binding`, at the top level and in each `env` block
  `backend-workers` lists (since `db` 0.10.1, `storage` 0.4.1 and
  `backend-workers` 0.6.2; before, each list was rewritten whole and a
  project's own entry was dropped). A second Hyperdrive or bucket you add by
  hand under another binding name stays on every rewrite, in its place:

  ```jsonc
  "r2_buckets": [
    { "binding": "ASSETS", "bucket_name": "assets" },     // yours, kept
    { "binding": "BUCKET", "bucket_name": "files-dev" }   // anbase's
  ]
  ```

  Read a hand-added one in code through
  `workerEnv<WorkerBindings>().ASSETS`, and add its field to your own type:
  `src/lib/bindings.ts` is regenerated whole and lists only anbase's.
- Removing the module (`anbase remove storage`, `anbase remove db`) deletes
  anbase's entry everywhere and keeps yours. Renaming the binding
  (`--answer storage.r2Binding=FILES`) replaces anbase's old entry; clearing
  the ids or buckets, or dropping the bare top-level value, removes anbase's
  entry where the answer no longer binds one. An entry under anbase's name
  in an `env` block `backend-workers` does not list is yours and stays.
  Comments on your entries stay too.
- `anbase upgrade` merges `wrangler.jsonc` line by line against its stored
  base, so a changed bucket or id lands beside your own entry when the two
  are on different lines (`merged`). An edit on the same lines as anbase's
  entry is a conflict to settle with `--take`/`--keep`.

```sh
anbase add backend-workers --answer backend-workers.environments=dev,prd
anbase upgrade db --answer db.hyperdriveIds=dev:<id>,prd:<id> --apply
```

### Turborepo task env

turbo runs every task in strict env mode by default: a task sees only the
variables `turbo.json` declares (plus framework ones such as Next.js's
`NEXT_PUBLIC_*`, which turbo infers itself). turbo also never loads a `.env`
file. So in CI, where values come from the job's environment rather than a
`.env`, an undeclared variable reaches `turbo run test` as unset. The
`turborepo` module declares every variable the other applied modules'
generated code needs a value for (a value it refuses to load or run
without), and the project's own variables from its answers.

Which list a name goes in follows one rule: a credential (a secret, or a URL
that carries a password) goes in `passThroughEnv`; everything else goes in
`env`. turbo hashes `env` values into the task's cache key and passes
`passThroughEnv` values without hashing them
([turborepo.dev/docs/reference/configuration](https://turborepo.dev/docs/reference/configuration)).
A credential changes who the task connects as, not what it produces, and
hashing it would give every machine with its own password its own cache
entries.

| Module | Task | `env` (hashed into the cache key) | `passThroughEnv` (available, not hashed) |
|---|---|---|---|
| `db` | `test` | - | `DATABASE_URL`, and the owner-URL variable when it is not `DATABASE_URL` (`DATABASE_MIGRATION_URL` whenever `db.appRole` is set; the grant tests connect as the owner through it) |
| `auth` | `test` | `BETTER_AUTH_URL`, `GOOGLE_CLIENT_ID` (with `google`), `WEB_APP_URL` (with `client.sameOriginApiProxy`, or `auth.organizations` with `auth.invitations`) | `BETTER_AUTH_SECRET`, `GOOGLE_CLIENT_SECRET` (with `google`) |
| `auth` | `build` | `WEB_APP_URL` (with `client.sameOriginApiProxy`: the SSR auth client reads it during `next build`) | - |
| `audit` | `test` | - | the `audit.cursorKeyEnv` variable (default `AUDIT_CURSOR_KEY`): `apps/backend/src/lib/audit.ts` refuses to load without it |
| `storage` | `test` | `S3_BUCKET`, `S3_ENDPOINT` | `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` (`S3_REGION` defaults to `auto`, so it is not declared) |
| `stripe` | `test` | - | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` |
| `polar` | `test` | - | `POLAR_ACCESS_TOKEN`, `POLAR_WEBHOOK_SECRET` (`POLAR_SERVER` defaults to `sandbox`) |

`client` adds nothing: turbo infers `NEXT_PUBLIC_*` for Next.js. Variables
with a working default are not declared: `cache`'s `REDIS_URL`, `email`'s
`EMAIL_*`/`CLOUDFLARE_*`, `posthog`'s `POSTHOG_*`, `shared`'s `LOG_LEVEL`,
`TRUSTED_ORIGINS`, `PORT` and `NODE_ENV` (and `shared`'s `DATABASE_URL`,
which is optional there; `db` declares it). When CI sets one of them,
declare it with the project answers below.

A module registered in `anbase.config.ts` declares its own the same way, as
an optional `taskEnv(answers, ctx)` on its `Module` (see `anbase-scaffold`):

```js
export default {
  id: "extra",
  // ...
  taskEnv: () => [{ name: "EXTRA_API_KEY", tasks: ["test"], credential: true }],
};
```

Each list is written in the order a fresh render gives it (modules in the
order they are listed, then the project's answers), so the file is the same
whatever order modules were applied in; names the project added to
`turbo.json` by hand follow anbase's, in their own order.

Answers:

| Answer | Type | Default | Effect |
|---|---|---|---|
| `envMode` | `strict` or `loose` | `strict` | `loose` writes `"envMode": "loose"`, so every task sees the whole environment; `strict` is turbo's default and is left out of the file. With `strict`, an `envMode` the project set itself is kept; one anbase wrote for an earlier `loose` answer is removed |
| `globalEnv` | comma-separated names, each optionally `PREFIX*`, `*`, or `!`-negated | empty | written as `globalEnv`: the project's own variables every task receives, hashed into every task's cache key (e.g. `APP_REGION`). A name dropped from the answer leaves the file; names the project added stay |
| `globalPassThroughEnv` | same as `globalEnv` | empty | written as `globalPassThroughEnv`: variables every task receives without them joining the cache key (e.g. `CI,VERCEL_*`). A name dropped from the answer leaves the file; names the project added stay |
| `env` | comma-separated `<task>:<name>` entries, `<task>` any task name in `turbo.json` (`lint`, `web#build`, `//#check`; not `constructor`, `__proto__` or another `Object.prototype` name), `<name>` as in `globalEnv` | empty | the project's own variables one task reads, added to that task's `env` after the modules' names (e.g. `test:PAGE_CURSOR_KEY,build:HOST_MINI_APPS`). Repeat a name once per task. List only your own names: the modules' are declared without them, so the answer never repeats them. A task the file does not have is not created (a warning names it); `anbase upgrade --apply` writes and retires entries on a task the project's file has. An entry (or wildcard) matching a module credential is refused, here and in `globalEnv` |
| `passThroughEnv` | same as `env` | empty | the project's own credentials one task reads, added to that task's `passThroughEnv` (e.g. `test:PAYMENT_API_KEY`). The same `<task>:<name>` in both `env` and `passThroughEnv` is refused. Per task, a credential wins: a name in a task's `passThroughEnv` (from a module or this answer) is dropped from that task's `env` |
| `omitEnv` | comma-separated names, each optionally `PREFIX*` | empty | variables the modules declare that `turbo.json` leaves out (e.g. `S3_REGION,POLAR_*`); a name already written goes on the next apply |
| `credentialEnv` | same as `omitEnv` | empty | variables the modules declare in `env` that go in `passThroughEnv` instead, unhashed |
| `taskEnv` | boolean | `true` | declares the module variables in the table above; `false` declares none (and removes the ones anbase wrote), for a project that declares its own. The project's `globalEnv`, `env` and `passThroughEnv` are written either way |
| `envInputs` | boolean | `true` | adds `"inputs": ["$TURBO_DEFAULT$", ".env*", "$TURBO_ROOT$/.env*"]` to the `envInputTasks`, so editing the package's or the root's `.env` is a cache miss; `false` leaves `inputs` out (and removes the ones anbase wrote) |
| `envInputTasks` | comma-separated `build`, `dev`, `typecheck`, `test` | `build,test` | the tasks `envInputs` adds the `.env*` inputs to |

With `taskEnv=false` and `envInputs=false` (and the default `envMode` and
empty `globalEnv`, `globalPassThroughEnv`, `env` and `passThroughEnv`), a
created `turbo.json` is exactly what `turborepo` 0.1.0 wrote, whatever other
modules are applied, and an existing one stays byte for byte: applying or
removing a module then does nothing to it.

```sh
anbase init app --preset full --answer turborepo.globalPassThroughEnv=CI --yes
```

With `db` and `auth` applied, the generated `test` task reads:

```json
"test": {
  "dependsOn": ["^build"],
  "env": ["BETTER_AUTH_URL", "GOOGLE_CLIENT_ID"],
  "passThroughEnv": ["DATABASE_URL", "BETTER_AUTH_SECRET", "GOOGLE_CLIENT_SECRET"],
  "inputs": ["$TURBO_DEFAULT$", ".env*", "$TURBO_ROOT$/.env*"]
}
```

Check what a task receives with `bunx turbo run test --dry=json`: each task's
`environmentVariables.specified` lists the declared names.

The project's own variables, next to the modules' (here with `audit`
applied):

```sh
anbase upgrade turborepo \
  --answer turborepo.env=test:PAGE_CURSOR_KEY,test:HOST_MINI_APPS \
  --answer turborepo.passThroughEnv=test:PAYMENT_API_KEY --apply
```

```json
"test": {
  "dependsOn": ["^build"],
  "env": ["PAGE_CURSOR_KEY", "HOST_MINI_APPS"],
  "passThroughEnv": ["DATABASE_URL", "AUDIT_CURSOR_KEY", "PAYMENT_API_KEY"],
  "inputs": ["$TURBO_DEFAULT$", ".env*", "$TURBO_ROOT$/.env*"]
}
```

The answers are recorded in the manifest, so every later `anbase upgrade`
and `anbase add` keeps them. An `--answer` replaces that answer's whole
value: to add a name, pass the current entries plus the new one (`anbase
list` does not show recorded values; read them from
`.anbase/manifest.json`, `modules.turborepo.answers`). These answers only
reach `turbo.json`: add the variables to `.env.example` yourself.

- **Existing projects**: `anbase upgrade` shows `turbo.json` as a
  `fast-forward` (or `merged` when the project edited it); `anbase upgrade
  --apply` writes the env lists and, with the default `envInputs`, the
  `inputs` entries - the one change a project with no declaring module
  sees. A project with `audit`, `storage`, `stripe` or `polar` applied by
  a CLI before `turborepo` 0.3.0 gains their variables the same way (for
  `audit`, `AUDIT_CURSOR_KEY`). A name the project put in
  `globalPassThroughEnv` to work around the missing one can then be dropped:
  `anbase upgrade turborepo --answer turborepo.globalPassThroughEnv=CI
  --apply` (the answer's other names, here `CI`). Change any answer the
  same way, e.g. `anbase upgrade turborepo --answer turborepo.envMode=loose
  --apply`. Nothing else is needed: no secret, env var or migration.
- **Adding or removing a declaring module later, re-applying one with new
  answers (`anbase add db --force --answer db.appRole=` drops
  `DATABASE_MIGRATION_URL`), or changing a `turborepo` answer with
  `anbase add turborepo --force --answer ...`**, rewrites only anbase's
  entries. `globalEnv`, `globalPassThroughEnv` and each task's `env`,
  `passThroughEnv` and `inputs` are merged: the project's own entries stay, entries anbase
  wrote and no longer writes (a removed module's names, a name dropped from
  an answer, the `.env*` inputs after `envInputs=false`) go, and
  `$TURBO_DEFAULT$` stays while other inputs of the project remain.
  `envMode` keeps the project's value (see `envMode` above). Nothing else
  changes: `$schema`, other keys (`ui`, `globalDependencies`, ...), every task's
  other keys, and the tasks themselves stay as the project has them, so a
  key or task the project deleted stays deleted. Applying `turborepo` to a
  project that already has a `turbo.json` merges the same way, except that
  nothing is removed: anbase has no record of what it wrote before.
- **Gotchas**:
  - A `turbo.json` with comments is not plain JSON: the module warns
    (`turbo.json is not plain JSON, so its task env and inputs were left
    alone`) and changes nothing. Declare the variables by hand, or remove the
    comments and re-run `anbase upgrade --apply`.
  - A task the project's `turbo.json` does not declare gets nothing: the
    module warns `turborepo: turbo.json has no tasks.test, so anbase did not
    declare its variables or .env* inputs there; add the task and re-apply
    to get them.` Add the task (`"test": {}` is enough), then
    `anbase add turborepo --force`.
  - A task whose own `inputs` leave out `$TURBO_DEFAULT$` lists every file
    it reads, so anbase adds nothing there (its list starts with
    `$TURBO_DEFAULT$`, which would widen yours back to the whole package)
    and warns: `turborepo: tasks.test.inputs in turbo.json leaves out
    $TURBO_DEFAULT$, so anbase did not add its .env* inputs; add them to
    that list if the task reads .env.`
  - A variable your own tests or build read (a payment key, a feature flag)
    is still yours to declare, through `turborepo.env` (or
    `turborepo.passThroughEnv` for a secret, `turborepo.globalEnv` for every
    task). The symptom of a missing one is the value being `undefined` under
    `turbo run` while it is set in the shell (for `audit`, the backend
    failing at startup on an empty cursor key).
  - `turborepo.env=PAGE_CURSOR_KEY` without a task is refused (`turborepo:
    env must be a comma-separated list of <task>:<name> entries, ...`): use
    `test:PAGE_CURSOR_KEY`, or `turborepo.globalEnv` for every task.
  - `turborepo.env=test:AUDIT_CURSOR_KEY`, `turborepo.env=test:DATABASE_*`
    or `turborepo.globalEnv=DATABASE_URL` is refused (`turborepo: env entry
    DATABASE_* hashes DATABASE_URL, which a module declares as a credential;
    ...`): a credential stays out of the cache key. Use `credentialEnv` to move a
    module's hashed name the other way.
  - The same check runs before `anbase add` or `anbase remove` writes
    anything, whenever turborepo is applied (or being applied) and the run
    adds or removes a module that declares task variables (`db`, `auth`,
    `audit`, `storage`, `stripe`, `polar`, or a registered module with
    `taskEnv`). With `turborepo.globalEnv=DATABASE*` recorded, `anbase add
    db` exits 1 with `error turborepo: globalEnv entry DATABASE* hashes
    DATABASE_URL, which a module declares as a credential; ...` and
    `Change the answer, or the recorded one in .anbase/manifest.json, then
    re-run. Nothing was applied.` Narrow the pattern first (`anbase upgrade
    turborepo --answer turborepo.globalEnv=<pattern> --apply`), then add
    the module. On `anbase remove`, a recorded answer turbo.json is built
    from (a hand-edited `db.migrationUrlEnv`, say) is checked the same way:
    `Fix the recorded answer, then re-run. Nothing was changed.`
  - A registered module that declares no `taskEnv` gets nothing declared:
    list the variables it reads with these answers.
  - A root `.env` that turbo passes nothing from still works locally: the
    generated scripts load it with `bun --env-file=../../.env` inside the
    task. Declarations matter where the job's environment, not a file, holds
    the value.

### Published auth links

With `client.sameOriginApiProxy=true` and `emailLink` or `google` in
`auth.methods`, the `auth` module publishes every link it sends on the web
origin instead of the internal `/api/auth` mount:

- `packages/shared/sent-links/index.ts` (exported as
  `<scope>/shared/sent-links`): a `SENT_LINKS` table of `published`/
  `internal` paths - `magicLinkVerify` (`<prefix>/sign-in-link` ->
  `/api/auth/magic-link/verify`), `oauthCallback`
  (`<prefix>/callback/:provider`) and `errorPage` (`<prefix>/error`,
  `internal: null`: a page the web app renders, never forwarded, served by
  `apps/client/src/app<prefix>/error/page.tsx` - moving
  `SENT_LINKS.errorPage.published` means moving that file). With
  `auth.organizations` and `auth.invitations` on, the table also has
  `invitation` (`<prefix>/invitation`, `internal: null`, `query: "id"`,
  served by `apps/client/src/app<prefix>/invitation/page.tsx`), and the
  table is written even without the proxy: invitation emails link to
  `pageUrl("invitation", WEB_APP_URL)` with `?<query>=<invitation id>`, and
  the page reads the same `query`. It is the project's own data, written only
  while not customised.
  The file calls `createSentLinks(SENT_LINKS)` from `@anbase/sent-links`
  (installed into `packages/shared`), which checks the table when it loads,
  and exports `publishedUrl`, `pageUrl`, `internalUrlFor` and
  `publishedLocation` from it (see the `anbase-sent-links` skill).
  `publishedUrl(key, internalUrl, origin)` throws on an unmapped key or path
  and on a page entry; `pageUrl(key, origin)` gives a page entry's URL and
  throws on a forwarded one.
- The magic-link mail links to
  `publishedUrl("magicLinkVerify", url, env.WEB_APP_URL)`; Google's
  `redirectURI` is `<WEB_APP_URL><prefix>/callback/google`.
- The backend's auth config sets `onAPIError.errorURL` to
  `pageUrl("errorPage", env.WEB_APP_URL)`, and the module writes
  `apps/client/src/app<prefix>/error/page.tsx` (project-owned, shows the
  `?error=` code through `components/auth/auth-error-notice.tsx`, with copy
  and classes from the auth config), so a failed OAuth callback lands on the web origin instead
  of better-auth's own `/api/auth/error`. Never forward `<prefix>/error`:
  once `errorURL` is set, better-auth's `/error` 302s to it, so a forward
  loops.
- One catch-all `apps/client/src/app<prefix>/[...link]/route.ts` (GET and
  POST) serves `forwardSentLink` from `apps/client/src/lib/sent-link-proxy.ts`:
  `createSentLinkForwarder(createSentLinks(SENT_LINKS), { proxy:
  createNodeHttpReverseProxy(apiOrigin), apiOrigin, extraApiOrigins })`, with
  `@anbase/sent-links` and `@anbase/reverse-proxy` installed into
  `apps/client`. `createNodeHttpReverseProxy` (`@anbase/reverse-proxy/node`)
  sends the browser's headers as they came; Node's `fetch` rewrites
  `sec-fetch-mode` to `cors`, and better-auth answers such a request with
  JSON instead of a redirect. `auth.sentLinkTransport` (derived default:
  `fetch` with `cloudflare-workers` applied, else `node-http`) picks
  `createFetchReverseProxy` with `fetch`, and with `service-binding` a
  forwarder over `cloudflare-workers.apiBinding` (node:http under `next dev`),
  so a Workers project needs no hand edit. It forwards `GET` and `POST` to `/api/auth/*` with manual
  redirects, relaying the status and every `Set-Cookie` unchanged; an
  unmapped path is 404 and never reaches the api, a `HEAD` (which Next
  answers with the `GET` handler) gets `204` without being forwarded, so a
  mail scanner's `HEAD` probe does not spend the link, and any other method
  gets `405`. A relative `Location` resolves against the internal URL the
  api answered. `publishedLocation` moves every relative `Location`, and every one on the
  `NEXT_PUBLIC_API_URL` or `BETTER_AUTH_URL` origin, to an absolute URL on
  the web origin of the request, with internal `SENT_LINKS` paths mapped to
  their published ones. A leading `//` or `/\` is collapsed, so a
  `callbackURL` like `/.//evil.com` cannot become a protocol-relative
  redirect. A `Location` on any other origin passes through.
- With `auth.emailLinkMode=confirm` (the default for new projects), the
  table also has `magicLinkConfirm` (`<prefix>/sign-in-link/confirm`,
  `forward: SENT_LINK_FORWARD.formAsQuery`), and
  `apps/client/src/app<prefix>/sign-in-link/page.tsx` shadows the catch-all
  for the emailed path: it renders a Continue form that posts the link's
  fields there, and only a same-origin post spends the link (see the
  `anbase-auth` skill's "Sign-in emails" section).
- `auth.publishedPrefix` (default `/auth`, a lowercase path, never `/api`
  or under `/api/`) sets `<prefix>`.
- Adopting the package in a project generated by `auth` before 0.10.0 (which
  inlined the helpers and the forwarder): `anbase upgrade auth` then
  `anbase upgrade auth --apply`. Both files are owned, so unedited ones
  fast-forward and edited ones merge (a conflict names the file), and the
  apply installs `@anbase/sent-links` in `packages/shared` and both packages
  in `apps/client`. A table you customised and keep still works with the new
  `sent-link-proxy.ts`, which needs only its `SENT_LINKS` export. The table
  is now checked when it loads: a bad path, a repeated or mismatched
  `:param`, or two published paths one request could match (`/auth/error`
  and `/auth/:step`) throw at startup. `publishedUrl`/`pageUrl` accept only
  forwarded/page keys. A `:param` holding an encoded `/` or `\` gets `404`,
  and a path-relative `Location` (`?error=x`) resolves against the internal
  URL the api answered (RFC 9110 section 10.2.2), so it lands on the
  published path (`<prefix>/sign-in-link?error=x`). An api redirect to an
  internal path the table does not list keeps that path on the web origin,
  which the `/api/*` rewrite serves. When an internal path has an old and a
  new published entry, redirects use the first in table order: put the new
  one first.
- Deploying the web app on Cloudflare (OpenNext, `cloudflare-workers`) with
  the api reached through a service binding needs no hand edit:
  `--answer auth.sentLinkTransport=service-binding` (with
  `cloudflare-workers.apiBinding` naming the binding, see "Service bindings
  between Workers") generates `sent-link-proxy.ts` on
  `createServiceBindingReverseProxy`, falling back to
  `createNodeHttpReverseProxy` under `next dev` (where the binding answers
  503 outside wrangler), and reading the request's real URL from OpenNext's
  own `x-opennext-initial-url` header - OpenNext deletes any client-sent
  `x-opennext-*` header before routing, so this one is never spoofed. The
  binding's name is `cloudflare-workers.apiBinding`'s value, typed on
  `CloudflareEnv` by `bun run cf-typegen`; keep `apiOrigin` equal to the
  origin better-auth builds its redirects on.
- Never edit a published path: add a new `SENT_LINKS` entry and keep the old
  one served while links already sent can still arrive.
- Proxied, with any `auth.methods`: the generated auth client's `baseURL` is
  the web origin (`window.location.origin` in the browser, `WEB_APP_URL` during
  SSR), so it calls `/api/auth` through the rewrite and the session cookie
  lands on the web host; `WEB_APP_URL` (default the web slot) is added to
  `.env.example` whenever the proxy is on.
- Proxy off (the default): nothing is published, links stay on `/api/auth`
  and the auth client's `baseURL` is `NEXT_PUBLIC_API_URL`. Publishing needs
  the web origin to receive the auth cookies, which is what the proxy gives
  it.

## Service bindings between Workers

Use a service binding when one of the project's Workers calls another,
typically the web Worker (`cloudflare-workers`) reading the session or data
from the API Worker (`backend-workers`) during server rendering. A Worker's
`fetch()` cannot reach a Worker route on its own zone ("Routes cannot be the
target of a same-zone `fetch()` call",
developers.cloudflare.com/workers/configuration/routing/routes/), and
OpenNext's template sets `global_fetch_strictly_public`, which sends a
same-zone `fetch()` back through Cloudflare's front door as an Internet
request. A service binding calls the other Worker directly, with no public
hop. Keep plain `fetch` for code that runs in the browser, or when the two
Workers are on different zones and the public round trip is acceptable.

Both Workers modules take the same `services` answer; `cloudflare-workers`
also takes `apiBinding`:

| Answer | Module | Type | Default | Effect |
|---|---|---|---|---|
| `services` | both | comma-separated `<BINDING>=<worker>[#<entrypoint>]`, each optionally overridden in one environment by `<env>:<BINDING>=<worker>[#<entrypoint>]` | none | one `services` entry per binding at the top level; each `env.<e>` block binds `<worker>-<e>` (wrangler does not inherit `services`), unless an override names its own Worker. On the client the entries follow the template's `WORKER_SELF_REFERENCE`, and a name OpenNext reads off the Worker's env is refused: its bindings (`ASSETS`, `IMAGES`, `WORKER_SELF_REFERENCE`, the `NEXT_INC_CACHE_*`, `NEXT_TAG_CACHE_*` and `NEXT_CACHE_DO_*` names) and its string vars (`NEXTJS_ENV`, `CACHE_PURGE_ZONE_ID`, `CACHE_PURGE_API_TOKEN`, `CF_WORKER_NAME`, `CF_PREVIEW_DOMAIN`, `CF_WORKERS_SCRIPTS_API_TOKEN`, `CF_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`) |
| `apiBinding` | `cloudflare-workers` | one of `services`' binding names, or empty | none | writes `apps/client/src/lib/api-fetch.ts` exporting `apiFetch`, and installs `@anbase/reverse-proxy` in `apps/client`. Empty writes no helper |

```sh
anbase add cloudflare-workers \
  --answer cloudflare-workers.environments=dev,prd \
  --answer cloudflare-workers.services=API=app-backend \
  --answer cloudflare-workers.apiBinding=API
```

writes, in `apps/client/wrangler.jsonc`:

```jsonc
"services": [
  { "binding": "WORKER_SELF_REFERENCE", "service": "app-client" },
  { "binding": "API", "service": "app-backend" }
],
"env": {
  "dev": { "services": [
    { "binding": "WORKER_SELF_REFERENCE", "service": "app-client-dev" },
    { "binding": "API", "service": "app-backend-dev" }
  ] },
  "prd": { "services": [ ... "app-backend-prd" ... ] }
}
```

`app-backend` is the API Worker's `backend-workers.workerName` (default
`<app>-backend`), so each environment binds the API Worker of the same
environment.

`apiFetch(input, init)` is a drop-in `fetch` for API calls from server code
(Server Components, route handlers, server actions). Pass it the same
absolute URL you would fetch over the network; only the transport changes:

| Where it runs | What it does |
|---|---|
| `next dev` (`NODE_ENV=development`) | plain `fetch`: the API runs on Bun outside wrangler, and a service binding there answers `503 Worker "<name>" not found. Make sure it is running locally.` |
| the deployed Worker, `bun run preview` | through the binding (`getCloudflareContext().env.<apiBinding>`), via `serviceBindingFetch` from `@anbase/reverse-proxy` |
| a Worker whose `wrangler.jsonc` lacks the binding | throws `wrangler.jsonc has no <apiBinding> service binding for this environment.` |

```ts
// apps/client/src/app/me/page.tsx (a Server Component)
import { cookies } from "next/headers";
import { connection } from "next/server";
import { apiFetch } from "@/lib/api-fetch";

const apiUrl = process.env.NEXT_PUBLIC_API_URL;

export default async function Page() {
  await connection();
  const cookie = (await cookies()).toString();
  const response = await apiFetch(`${apiUrl}/api/me`, { headers: { cookie } });
  return <pre>{await response.text()}</pre>;
}
```

`await connection()` (or `export const dynamic = "force-dynamic"`) keeps the
page rendered per request. Without it, a page with no other request data is
prerendered by `next build`, which runs in Node outside the Worker: there is
no binding there, so `apiFetch` throws the "no service binding" error and the
build fails. Forward the headers the API needs (the `cookie`), never the
whole `headers()`: the rest describe the browser's request to the web
Worker.

With the `eden` module, give a server-only Treaty client the helper as its
fetcher: `treaty<App>(baseUrl, { fetcher: apiFetch })`. Keep the generated
`api-client.ts` for the browser: `apiFetch` imports `@opennextjs/cloudflare`,
which is server code.

Adopting it in an existing project:

```sh
anbase upgrade cloudflare-workers \
  --answer cloudflare-workers.services=API=app-backend \
  --answer cloudflare-workers.apiBinding=API          # dry run: wrangler.jsonc merged, api-fetch.ts new
anbase upgrade cloudflare-workers \
  --answer cloudflare-workers.services=API=app-backend \
  --answer cloudflare-workers.apiBinding=API --apply
```

On disk: the `services` list of the top level and every environment gains
the entries, `api-fetch.ts` is written, and `@anbase/reverse-proxy` is
installed in `apps/client`. No secret or env var is needed, and no
`cf-typegen` run: `apiFetch` reads the binding by name and checks it at
runtime. On the backend,
`anbase upgrade backend-workers --answer backend-workers.services=... --apply`
does the same for its `wrangler.jsonc`.

Changed in `backend-workers` 0.4.0: `services` in the backend's
`wrangler.jsonc` is anbase's entry by entry, keyed by `binding`, at the top
level and in the `env` blocks its answers list. A service binding you add by
hand under another name now stays on every re-apply (0.3.0 rewrote the whole
list and dropped it); one the `services` answer stops naming is removed; an
`env` block the answers never listed is left as you wrote it. Nothing to do
on upgrade.

Gotchas:

- The client's `wrangler.jsonc` is written once, on the first `anbase add
  cloudflare-workers`; later answer changes reach it only through `anbase
  upgrade`, which merges them into the file. `anbase add cloudflare-workers
  --force` leaves an existing file alone.
- `bun run preview` goes through the binding, so the API Worker must run
  under wrangler too (`bun run dev:worker` in `apps/backend`); otherwise
  every call answers `503`.
- A binding to a Worker that does not exist fails the deploy
  (developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/).
  Deploy the API Worker of each environment before the web Worker binding
  it.
- Through the binding, `apiFetch` passes only the method, headers, body,
  `redirect` and `signal`. Next's own fetch options (`cache`, `next: {
  revalidate }`) apply under `next dev` and are dropped on Workers, where
  workerd would otherwise throw `Unsupported cache mode` for `cache:
  "force-cache"`: a call that asks for Next's cache is simply uncached there.
- The binding reaches the API Worker's `fetch` with the URL you passed, and
  `Host` and hop-by-hop headers are dropped, so the API sees its own host and
  the path you asked for (better-auth's origin checks included).
- A redirect comes back as it is (`redirect: "manual"`), in `next dev` and on
  Workers alike: a followed redirect through a binding is re-dispatched to the
  API Worker, not the network, so one to another origin would reach the
  wrong Worker. Pass `redirect: "follow"` only for redirects that stay on the
  API.
- `anbase add cloudflare-workers --force --answer
  cloudflare-workers.apiBinding=API` over an existing `wrangler.jsonc` writes
  `api-fetch.ts` but not the binding, and warns: `apps/client/wrangler.jsonc
  was left as it is and has no API service binding, which
  apps/client/src/lib/api-fetch.ts uses; run anbase upgrade
  cloudflare-workers --apply to write it.`
- Clearing `apiBinding` (`anbase add cloudflare-workers --force --answer
  cloudflare-workers.apiBinding=`) or `anbase remove cloudflare-workers`
  deletes an unedited `api-fetch.ts`, then uninstalls `@anbase/reverse-proxy`
  from `apps/client` once no source file there names it (the `auth`
  module's `sent-link-proxy.ts` does, so it stays with published auth links;
  `node_modules`, `dist` and dot directories such as `.next` are not read).
  A package the project installed itself is never removed by a run that had
  no `apiBinding` recorded. `anbase upgrade --answer
  cloudflare-workers.apiBinding= --apply` does the same as an after-apply
  step (its dry run lists `apps/client: bun remove @anbase/reverse-proxy,
  once no source file there imports @anbase/reverse-proxy` under `After
  --apply, on this project:`), after it has deleted the unedited
  `api-fetch.ts`. A package kept because another file imported it is
  removed by any later `anbase upgrade --apply` once nothing in
  `apps/client` names it while `apiBinding` stays empty, with or without a
  new answer; a failed `bun remove` is retried the same way. While a file
  imports it, the upgrade lists and removes nothing.

## Durable jobs on Cloudflare Workflows

Use this when the backend runs on Workers (`backend-workers`) and has
`@anbase/durable` jobs: background work, retries, cron. A Worker has no
long-lived process for `inProcessExecutor`, so jobs run
as Cloudflare Workflow instances. The answers generate the wrangler
binding, the Workflow class, the executor your code starts jobs through,
and the scope that gives the Workflow and every step the same bindings a
request gets (the per-call database, R2 bucket, `send_email`). Without them
a project hand-writes all four. Leave `workflows` empty on a backend that
only serves requests.

| Answer | Type | Default | Effect |
|---|---|---|---|
| `workflows` | comma-separated `<BINDING>=<workflow>#<Class>`, each optionally renamed in one environment by `<env>:<BINDING>=<workflow>`. `<workflow>`: 1-64 letters, digits, `_` and `-`, starting with a letter, digit or `_` (wrangler's rule); `<Class>`: PascalCase, at most 40 characters, not a name the generated module uses (`WorkflowEntrypoint`, `WorkflowEvent`, `WorkflowStep`, `WorkerBindings`, `Promise`, `Readonly`, `T`) | none | one `workflows` entry per binding at the top level and in each `env.<e>` block (wrangler does not inherit it), named `<workflow>-<e>` unless renamed; a `<BINDING>: WorkflowBindingLike` field on `WorkerBindings`; one `export class <Class> extends WorkflowEntrypoint` per entry; a `durableOn.<BINDING>` executor |
| `workflowSchedules` | `;`-separated `<BINDING>=<cron>`, each optionally `<env>:<BINDING>=<cron>` or `<env>:<BINDING>=off`. A cron has Cloudflare's five fields (developers.cloudflare.com/workers/configuration/cron-triggers/#supported-cron-expressions): minute and hour take digits and `* , - /`; day of month adds `L` and `W`; month adds `JAN`-`DEC`; day of week adds `L`, `#` and `SUN`-`SAT` (1 is Sunday). Anything else is refused before anything is written | none | the entry's `schedules`, each cron once. Bare crons apply to the top-level Worker and every environment; an environment with entries of its own for a binding gets only those, and `off` gives it none |
| `durableWorkflow` | one of `workflows`' bindings | the first `workflows` binding (recorded as nothing, so it follows the list) | the Workflow `durable` in `src/lib/durable.ts` starts jobs on |
| `workflowJobsFile` | camelCase file name, not `index`, `app`, `worker` | `jobs` | the project-owned `src/<name>.ts` the classes read their jobs from |
| `workerTypesPath` | a path relative to `apps/backend` ending in `.d.ts`, with no `.` or `..` segment | `.wrangler/types/worker-configuration.d.ts` | where `cf-typegen` writes wrangler's types and what `src/lib/workflows.ts` references; a path outside `.wrangler` is added to `apps/backend/.gitignore` (the generated `biome.json` follows `.gitignore`, so biome skips it too) |

```sh
anbase add backend-workers \
  --answer backend-workers.environments=dev,prd \
  --answer 'backend-workers.workflows=JOBS=app-jobs#DurableJobs' \
  --answer 'backend-workers.workflowSchedules=JOBS=*/5 * * * *;dev:JOBS=off'
```

What lands in `apps/backend`:

| File | Owner | Content |
|---|---|---|
| `wrangler.jsonc` | anbase, key by key | `"workflows": [{ "binding": "JOBS", "name": "app-jobs", "class_name": "DurableJobs", "schedules": ["*/5 * * * *"] }]`, and in `env.dev`/`env.prd` the same entry named `app-jobs-dev`/`app-jobs-prd` (no `schedules` in `dev`). A `workflows` entry under another binding, written by hand, stays |
| `src/lib/workflows.ts` | anbase, regenerated while unedited | `DurableJobs` running `runDurableJob(workflowJobs.DurableJobs, event, step, { aroundStep })` inside `runInBindings(this.env, this.ctx, ...)`, and every step callback inside it again |
| `src/lib/durable.ts` | anbase, regenerated while unedited | `durableOn`: one `createRequestScopedExecutor` per Workflow binding (`durableOn.JOBS`), each on its Workflow inside a Worker call and on one shared `inProcessExecutor()` anywhere else; `durable`: `durableOn.<durableWorkflow>` |
| `src/lib/bindings.ts` | anbase, regenerated whole | `JOBS: WorkflowBindingLike`, `around` built from `composeWorkerScopes`, and `runInBindings(env, ctx, fn)` |
| `src/jobs.ts` | the project, seeded once | `export const workflowJobs = { DurableJobs: [] } satisfies Record<string, readonly AnyDurableJob[]>` |
| `src/worker.ts` | the project | gains `export * from "./lib/workflows";` while it is still as generated |
| `package.json` | scripts while still as generated | `cf-typegen`: `mkdir -p .wrangler/types && wrangler types .wrangler/types/worker-configuration.d.ts`; `typecheck`: `bun run cf-typegen && tsc --noEmit` (the class extends `cloudflare:workers`' `WorkflowEntrypoint`, typed by wrangler's output, which `.wrangler` keeps out of git and biome); `@anbase/durable` installed |

Add jobs in the seeded file and start them through `durable`:

```ts
// apps/backend/src/jobs.ts
import type { AnyDurableJob, DurableJob } from "@anbase/durable";

export const reportJob: DurableJob<{ id: string }> = {
  name: "report.build",
  async handler({ input, step }) {
    await step.run("render", () => renderReport(input.id), { retries: { limit: 3, delayMs: 1_000 } });
  },
};

export const workflowJobs = {
  DurableJobs: [reportJob],
} satisfies Record<string, readonly AnyDurableJob[]>;

// apps/backend/src/routes/app.ts
import { Elysia } from "elysia";
import { reportJob } from "../jobs";
import { durable } from "../lib/durable";

export const appRoutes = new Elysia({ name: "appRoutes" }).post("/reports/:id", async ({ params }) => {
  await durable.run(reportJob, { id: params.id });
  return { queued: true };
});
```

With several Workflows, start a job on a given one through `durableOn`:
`await durableOn.MAIL.run(digestJob, { userId })`. The Workflow class that
runs it must list the job in the seeded file (`workflowJobs.Mail`).

Which executor a call gets depends on whether it runs inside a Worker call
(`currentWorkerContext()`): a request (through `around`) and a Workflow run
or step (through `runInBindings`) are; a `scheduled` or `queue` handler you
add to `src/worker.ts` is not until it wraps its work in
`runInBindings(env, ctx, fn)`, and until then `durable` runs jobs in
process, inside that handler.

Checked under `wrangler dev` 4.143.1: `POST` to such a route answered
`{ kind: "cloudflare_workflows" }`, the Workflow ran the job, and
`currentWorkerContext()` was set in the run and in both step forms. A job
with a cron trigger runs when the Workflow's schedule fires; list its cron
in `workflowSchedules` (`workflowSchedules(jobs)` from `@anbase/durable`
prints them). On Bun (`bun run dev`, tests) `durable.run` runs the job
inline; cron jobs do not fire there.

Adopting it in an existing project:

```sh
anbase upgrade backend-workers --answer 'backend-workers.workflows=JOBS=app-jobs#DurableJobs'           # dry run
anbase upgrade backend-workers --answer 'backend-workers.workflows=JOBS=app-jobs#DurableJobs' --apply
cd apps/backend && bun run typecheck    # generates wrangler's types, then tsc
```

The dry run lists `wrangler.jsonc`, `bindings.ts` and `worker.ts` as
fast-forward (merged when edited), `workflows.ts` and `durable.ts` as new,
`jobs.ts` under "Seeded files", the two scripts as `~` updates and `bun add
@anbase/durable` under installs. No secret or env var is needed.

Gotchas:

- An edited `src/worker.ts` is left alone, with a warning: add `export *
  from "./lib/workflows";` yourself, or wrangler cannot find the class
  (`class_name` must be exported from the Worker's main module).
- A second Workflow class needs its own key in the seeded jobs file, which
  anbase never rewrites: `tsc` fails with `Property '<Class>' does not
  exist` until you add `<Class>: []`.
- Dropping `workflows` with `anbase add backend-workers --force --answer
  backend-workers.workflows=` or `anbase upgrade --answer
  backend-workers.workflows= --apply` removes anbase's `workflows` entries
  and deletes `workflows.ts` and `durable.ts` while unedited. An edited one
  stays (upgrade lists it as `edited` under "Owned files no longer
  generated"): delete it by hand, since it imports `cloudflare:workers` and
  the removed binding field, so `tsc` fails while it stays.
- Dropping `workflows` (`anbase add backend-workers --force --answer
  backend-workers.workflows=`, or `anbase upgrade --answer
  backend-workers.workflows= --apply`) or `anbase remove backend-workers`
  uninstalls `@anbase/durable` from `apps/backend` once no source file there
  names it (`node_modules`, `dist` and dot directories are not read). The
  upgrade dry run lists it under `After --apply, on this project:` as
  `apps/backend: bun remove @anbase/durable, once no source file there
  imports @anbase/durable`. The seeded `src/jobs.ts` imports it, so it stays
  installed until you delete that file; the run logs `@anbase/durable is
  still imported in apps/backend, so it stays installed.` Every later
  `anbase upgrade --apply` checks again, whether or not an answer changed
  in between: while `workflows` is empty, `apps/backend/package.json`
  declares `@anbase/durable` and no source file there names it, the apply
  runs `bun remove @anbase/durable` (the dry run lists the step). So after
  deleting `src/jobs.ts` (or after a `bun remove` that failed), a plain
  `anbase upgrade --apply` finishes the job. While any source file imports
  it, nothing is listed or removed, so a project that uses
  `@anbase/durable` without Workflows keeps it; one that declares it
  without importing it anywhere loses it on the next `--apply` while
  `workflows` is empty (`add --force` still removes it only when it drops
  `workflows` itself).
- Dropping an environment (`backend-workers.environments=dev,prd` to `prd`)
  leaves the `env.dev` block with the `workflows` and `services` entries
  anbase wrote there: anbase no longer manages that block, and it may hold
  your own keys. Delete the block, or its entries, by hand.
- Moving `workerTypesPath` rewrites `cf-typegen` while it still reads as
  anbase wrote it for the old path; the old types file stays where it was.
- `typecheck` runs `wrangler types`, which reads only `wrangler.jsonc` and
  needs no Cloudflare login or network; run it after changing bindings by
  hand too.
- A Workflow keeps its own copy of every step result (max 1 MiB each) and
  replays steps by name, so keep step ids stable across deploys (see the
  `anbase-durable` skill).

## PostHog

`anbase add posthog` (needs `client`) starts posthog-js in the browser and,
with a backend, gives it a `posthog-node` client. By default posthog-js
starts from Next's `src/instrumentation-client.ts`, which "run[s] before your
application becomes interactive" (Next.js 16 `instrumentation-client.md`), so
a visit that closes in a few seconds is still recorded; starting it in a
provider's `useEffect` waits for hydration.

| Answer | Type | Default | Effect |
|---|---|---|---|
| `posthog.initLocation` | `instrumentation-client` or `provider` | `instrumentation-client` | where posthog-js starts: `src/instrumentation-client.ts` (Next.js 15.3+), or the provider's effect for an older Next.js |
| `posthog.region` | `us` or `eu` | `us` | the PostHog Cloud region both hosts follow: `https://us.i.posthog.com` and `https://us.posthog.com`, or `https://eu.i.posthog.com` and `https://eu.posthog.com` (posthog.com/docs/api) |
| `posthog.apiHost` | empty or an `http(s)` URL, no trailing slash | empty: the region's | the ingestion host the browser and server clients fall back to, and the value `.env.example` gives `NEXT_PUBLIC_POSTHOG_HOST` and `POSTHOG_HOST`, e.g. a reverse proxy |
| `posthog.uiHost` | empty, `none` or an `http(s)` URL | empty: the region's | posthog-js's `ui_host`, PostHog's own app, so toolbar and replay links work when the ingestion host is a reverse proxy (posthog.com/docs/advanced/proxy); `none` leaves it out |
| `posthog.defaults` | a posthog-js defaults date (`YYYY-MM-DD`) or `unset` | `2026-05-30` | posthog-js's `defaults` snapshot (the date PostHog's Next.js guide uses), which turns on the SDK's dated defaults; a date the installed posthog-js does not know fails `tsc` (`Type '"2026-01-01"' is not assignable to type 'ConfigDefaults'`) |
| `posthog.personProfiles` | `identified_only`, `always`, `never` | `identified_only` | posthog-js's `person_profiles` |

```sh
anbase add posthog --answer posthog.region=eu
```

What it writes in `apps/client`:

```ts
// src/lib/posthog-client.ts
import posthog from "posthog-js";

let started = false;

export function startPostHog(): void {
  if (started) return;
  started = true;
  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  if (key === undefined || key === "") return;
  posthog.init(key, {
    api_host: process.env.NEXT_PUBLIC_POSTHOG_HOST ?? "https://eu.i.posthog.com",
    ui_host: "https://eu.posthog.com",
    defaults: "2026-05-30",
    capture_pageview: "history_change",
    capture_pageleave: true,
    person_profiles: "identified_only",
  });
}

startPostHog();
```

- `src/instrumentation-client.ts` gains `import "./lib/posthog-client";`.
  A file the project already has (error tracking, polyfills) keeps its code:
  the line is added at the top, and `anbase remove posthog` takes only that
  line out (the file is deleted when nothing else is left).
- `src/providers/posthog-provider.tsx` renders
  `<PostHogProvider client={posthog}>` only, which never starts posthog-js
  (posthog-js/react's provider initializes only when given `apiKey`), and
  is wired into `app/layout.tsx`. With `initLocation=provider` it calls
  `startPostHog()` in its effect instead and no instrumentation file is
  written.
- Without `NEXT_PUBLIC_POSTHOG_KEY` nothing starts; no `posthog.__loaded`
  guard is read (not public posthog-js API).

Adopting it in an existing project:

- Managed project: `anbase upgrade posthog --apply` writes the two new files
  and fast-forwards (or merges) the provider. If the project already has its
  own `src/instrumentation-client.ts`, the upgrade reports it as differing
  from the render: add `import "./lib/posthog-client";` to it by hand, and
  never `--adopt` it (that would replace your file with the one line).
- Create-once project: `anbase upgrade` lists `posthog 0.2.0` under
  "Changes to make by hand"; move `posthog.init` into
  `src/lib/posthog-client.ts` as above, import it from
  `src/instrumentation-client.ts`, and reduce the provider to
  `<PostHogProvider client={posthog}>`.

Gotchas:

- Next.js before 15.3 does not load `instrumentation-client.ts`: pass
  `--answer posthog.initLocation=provider`.
- Session replay also needs recording turned on in the PostHog project's
  settings; that is not code.
- Changing an answer later rewrites only files still as generated (`anbase
  upgrade posthog --answer ... --apply` in a managed project); an edited
  `posthog-client.ts` is yours.

## App Durable Objects and WebSocket routes

Use these `backend-workers` answers when the backend Worker needs an app Durable Object: one serialised instance per name (a document, a room, a counter) with its own storage, optionally reached by browsers over a WebSocket. The answers generate the wrangler binding in every Worker, the migration that creates each class, a typed stub accessor, the class export wrangler needs, a class file seeded once, and an authenticated upgrade route. Without them a project hand-writes all six and keeps the migration list right by hand. Leave `durableObjects` empty when the backend has none, or when the class lives in another Worker. For background work and retries, use Workflows (above) instead.

| Answer | Type | Default | Effect |
|---|---|---|---|
| `durableObjects` | comma-separated `<BINDING>=<Class>` (`<BINDING>` at most 40 characters; `<Class>` PascalCase, at most 40, not `DurableObject`, `DurableObjectNamespace`, `WorkerBindings`, `WebSocket`, `WebSocketPair`, `Request`, `Response`, `Promise`, `ArrayBuffer`, `Set`, `Principal`, nor a `workflows` class) | none | a `durable_objects.bindings` entry at the top level and in every `env.<e>` block (wrangler does not inherit it), one migration per class appended to `migrations` (top level; environments inherit it), a `DurableObjectNamespace<Class>` field on `WorkerBindings`, an accessor in `src/lib/object-stubs.ts`, the class re-exported from `src/lib/durable-objects.ts` and `src/worker.ts`, and `src/<durableObjectsDir>/<class-name>.ts` seeded once |
| `durableObjectStorage` | `sqlite` or `kv` for every class, and/or `<BINDING>=<sqlite or kv>` for one | `sqlite` | the migration list the class is created in: `new_sqlite_classes` or `new_classes`. SQLite is Cloudflare's recommendation for new classes and the only backend on the Free plan |
| `durableObjectRoutes` | comma-separated `<BINDING>=<prefix>`; a lowercase path not under `/api/auth`, `/api/webhooks`, `/auth` or `auth.publishedPrefix`, and no prefix inside another | none | `GET <prefix>/<name>` with `Upgrade: websocket` opens the named object's WebSocket; the class is seeded as a WebSocket room |
| `durableObjectRouteAuth` | `session`, `mcp-token`, `custom` or `none` for every route, and/or `<BINDING>=<mode>` for one | `session` | `session`: a better-auth session (needs the `auth` module); a request with an `Origin` must name one of `TRUSTED_ORIGINS`, and a browser request (Fetch metadata) with no `Origin` is refused; `mcp-token`: an MCP OAuth access token in `Authorization: Bearer` (needs `auth.mcpOAuth`), checked for signature, issuer, audience, lifetime and `durableObjectRouteScopes`; `custom`: your own `resolvePrincipal(request)` in `src/<durableObjectsDir>/principal.ts`, seeded once to refuse everyone; `none`: anyone, only when spelled out, and every apply warns that the route is public |
| `durableObjectRouteScopes` | comma-separated scopes, each one of `auth.mcpScopes`, or empty | empty: every scope `auth.mcpScopes` lists | the scopes an `mcp-token` route requires of the token |
| `durableObjectHibernation` | `true` or `false` for every class, and/or `<BINDING>=<true or false>` for one | `true` | the seeded room uses the WebSocket Hibernation API (no duration billed while sockets are idle) or the standard API (the object stays in memory while a socket is open). Only the seed follows it |
| `durableObjectNameMaxLength` | integer 1-1024 | `128` | the longest object name a route answers for; longer gets `404` |
| `durableObjectsDir` | lowercase directory name | `objects` | where the class files (and a `custom` route's `principal.ts`) are seeded, under `src` |

```sh
anbase add backend-workers \
  --answer backend-workers.environments=dev,prd \
  --answer backend-workers.durableObjects=DOCS=DocumentRoom,COUNTERS=Counter \
  --answer backend-workers.durableObjectStorage=sqlite \
  --answer backend-workers.durableObjectRoutes=DOCS=/documents
```

What lands in `apps/backend`:

| File | Owner | Content |
|---|---|---|
| `wrangler.jsonc` | anbase, key by key | `"durable_objects": { "bindings": [{ "name": "DOCS", "class_name": "DocumentRoom" }, ...] }` at the top level and in `env.dev`/`env.prd`; `"migrations": [{ "tag": "DocumentRoom", "new_sqlite_classes": ["DocumentRoom"] }, { "tag": "Counter", ... }]` |
| `src/lib/bindings.ts` | anbase, regenerated whole | `DOCS: DurableObjectNamespace<DocumentRoom>`, and `routeDurableObjects` as the innermost `around` layer |
| `src/lib/object-stubs.ts` | anbase, regenerated while unedited | `documentRoom(name)` and `counter(name)`, each `workerEnv<WorkerBindings>().<BINDING>.getByName(name)`, and `OBJECT_PRINCIPAL_HEADER`/`OBJECT_NAME_HEADER` |
| `src/lib/object-routes.ts` | anbase, regenerated while unedited (only with routes) | the route table and `routeDurableObjects` |
| `src/lib/durable-objects.ts` | anbase, regenerated while unedited | `export { DocumentRoom } from "../objects/document-room";` per class, with wrangler's types referenced |
| `src/objects/document-room.ts`, `src/objects/counter.ts` | the project, seeded once | `class DocumentRoom extends DurableObject<WorkerBindings>`: with a route, `fetch` asks `canConnect(principal, name)`, accepts the WebSocket and stores the principal with it (`serializeAttachment`), and `webSocketMessage` relays each message to the room's other sockets, closing one whose send fails; without one, an empty class to add RPC methods to |
| `src/objects/principal.ts` | the project, seeded once (only with a `custom` route) | `resolvePrincipal(request)`, returning the caller's id or the refusing `Response`; it refuses everyone (`401`) until you write it |
| `src/worker.ts` | the project | gains `export * from "./lib/durable-objects";` while it is still as generated |
| `package.json` | scripts while still as generated | `cf-typegen` and `typecheck` generate wrangler's types first (the classes extend `cloudflare:workers`' `DurableObject`), as with Workflows |

Call an object from app code through its accessor, over RPC or `fetch`:

```ts
// apps/backend/src/objects/counter.ts - your file
import { DurableObject } from "cloudflare:workers";
import type { WorkerBindings } from "../lib/bindings";

export class Counter extends DurableObject<WorkerBindings> {
  async increment(): Promise<number> {
    const next = ((await this.ctx.storage.get<number>("count")) ?? 0) + 1;
    await this.ctx.storage.put("count", next);
    return next;
  }
}

// apps/backend/src/routes/app.ts
import { Elysia } from "elysia";
import { counter } from "../lib/object-stubs";
export const appRoutes = new Elysia({ name: "appRoutes" }).post("/counters/:id", async ({ params }) => ({
  count: await counter(params.id).increment(),
}));
```

A browser on the app's own origin opens a room with `new WebSocket("wss://example.com/documents/<name>")`; the session cookie goes with it. How a route answers:

| Request | Answer |
|---|---|
| `GET <prefix>/<name>` with `Upgrade: websocket`, caller let through, and the class's `canConnect` returns true | the object's `101`; the object reads the caller from `OBJECT_PRINCIPAL_HEADER` (the user id; the token's subject, or `client:<client id>` for a client acting for itself; your resolver's value; empty on a public route) and the name from `OBJECT_NAME_HEADER`. Values the client sent under those headers are overwritten |
| no `Upgrade: websocket` | `426` |
| a name outside `A-Z a-z 0-9 . _ ~ -` or longer than `durableObjectNameMaxLength`, or a method other than `GET` | `404` |
| `session`: no session / an `Origin` not in `TRUSTED_ORIGINS`, or a browser request with no `Origin` | `401` / `403` |
| `mcp-token`: a missing or refused token | the guard's `401` or `403` with its `WWW-Authenticate` challenge |
| `custom`: `resolvePrincipal` returns a `Response` | that response |
| the seeded class's `canConnect(principal, name)` returns false, which it does for everyone until you write it | `403` |

Checked: the generated `object-routes.ts` run in a test with stubbed auth (`403` foreign origin, `401` no session, `426` plain `GET`, `404` for `%2F` or a 129-character name, client-sent headers replaced by the session user and the name); under `wrangler dev` (wrangler 4.147), `101` for two sockets on one name and one on another, a message relayed only within its room; `wrangler deploy --dry-run` lists the bindings; the generated project typechecks against `wrangler types`.

Adopting it in an existing project:

```sh
anbase upgrade backend-workers --answer backend-workers.durableObjects=DOCS=DocumentRoom          # dry run
anbase upgrade backend-workers --answer backend-workers.durableObjects=DOCS=DocumentRoom --apply
cd apps/backend && bun run typecheck && bun run deploy:<env>
```

The dry run lists `wrangler.jsonc`, `bindings.ts` and `worker.ts` as fast-forward (merged when edited), the generated files as new and the class file under "Seeded files". No secret or env var is needed; the first deploy runs the migration.

Gotchas:

- Authorization per object is yours, and fails closed: the route only proves who the caller is (a signed-in user, a token holder, whoever `resolvePrincipal` accepts, anyone on a `none` route), and the seeded `canConnect(principal, name)` returns `false`, so every connection gets `403` until you write who may open which name. Write it in the class file, e.g. a member list kept in the object's storage:

  ```ts
  protected async canConnect(principal: string | null, _name: string | null): Promise<boolean> {
    const members = await this.ctx.storage.get<string[]>("members");
    return principal !== null && principal !== "" && (members ?? []).includes(principal);
  }
  ```
- Only the generated route sets `OBJECT_PRINCIPAL_HEADER` and `OBJECT_NAME_HEADER`, overwriting what the client sent. If your own Worker code forwards an inbound request to an object stub, pass it through `withoutRouteHeaders(request)` from `src/lib/object-stubs.ts` first, or the client could name itself. An external request has no other way to reach an object.
- The route runs before Elysia, inside the Worker's `around` layers (so the request's database and storage are in scope), because Elysia rebuilds a returned `Response` and would drop the WebSocket a Durable Object answers with. Elysia's own plugins (access log, request id, CORS, a `rateLimitGuard`) do not see these requests; limit connections in the class (`this.ctx.getWebSockets().length`) when a room must cap them. On the Bun entry there is no Durable Object, so the routes exist only on the Worker.
- Browsers cannot set `Authorization` on a WebSocket, so `mcp-token` routes are for non-browser clients.
- Migrations only grow: removing a class from `durableObjects`, renaming it or changing its `durableObjectStorage` is refused (`durableObjects drops DocumentRoom, whose class wrangler.jsonc already has a migration for`), in `add` and in `upgrade` alike, because the migration that does it deletes or moves the stored data. Renaming a binding is fine. To delete a class, write the `deleted_classes` migration and remove its binding and class file by hand, then its entry in `.anbase/manifest.json`.
- Your own `durable_objects` bindings and `migrations` (a rate limiter's, say) stay where they are; anbase appends its classes after them and never adds a second migration for a class a migration already creates. A migration tag another migration holds gets a `-2` suffix.
- Inside a Durable Object the request-scoped helpers (`storage`, `database`, `workerEnv`) are not in scope: use `this.env` and `this.ctx.storage`.
- The seeded room relies on the runtime answering Close frames, which compatibility dates from `2026-04-07` do; with an older `compatibilityDate`, add a `webSocketClose` that calls `ws.close(code, reason)`.
- Removing the `auth` module (or `auth.mcpOAuth`) while a route still uses it leaves `object-routes.ts` importing what is gone; change `durableObjectRouteAuth` first.
- workerd strips the `Upgrade` header from the `426` answer, so a client sees only the status.

## Cloudflare Containers for jobs

Use these `backend-workers` answers when a job needs what a Worker cannot run: headless Chromium, ffmpeg, a native binary, minutes of CPU. Each container class is one of your app Durable Objects (above) that extends `Container` from `@cloudflare/containers`; a Workflow job starts one container per job and waits, in a durable step, for the container to report back. Without them a project hand-writes the class, the Dockerfile, the wrangler `containers` entry in every environment, and the plumbing that turns "the container finished" into a Workflow event. Leave `containers` empty for work a Worker can do; use Workflows alone for that.

Requires: the class in `durableObjects` (SQLite storage, no route) and a `workflows` entry to report to. Docker must be running for `wrangler deploy` and `wrangler dev` (Cloudflare's Containers docs).

| Answer | Type | Default | Effect |
|---|---|---|---|
| `containers` | comma-separated `durableObjects` bindings | none | each is a container: a `containers` entry at the top level and in every `env.<e>` block (wrangler does not inherit `containers`), the class seeded on `@cloudflare/containers` (pinned `0.3.7`), `ContainerProxy` exported from the Worker, and a `run<Class>Job` helper |
| `containerImages` | an image for every container, and/or `<BINDING>=<image>`: a Dockerfile path relative to `apps/backend`, a directory holding one, or an image reference | empty: `./<containersDir>/<class-name>/Dockerfile` | the entry's `image`; only the default path gets a seeded `Dockerfile` and `job.ts` |
| `containerBuildContexts` | a directory relative to `apps/backend`, for every container and/or `<BINDING>=<directory>` | empty: the Dockerfile's directory (wrangler's default) | the entry's `image_build_context`, for a Dockerfile that copies files outside its own directory; clearing it removes the value anbase wrote |
| `containerInstanceTypes` | `lite`, `basic`, `standard-1` to `standard-4`, for every container and/or `<BINDING>=<type>` | `lite` (wrangler's default) | the entry's `instance_type` (`lite` 1/16 vCPU, 256 MiB; `standard-4` 4 vCPU, 12 GiB) |
| `containerMaxInstances` | a whole number from 1, for every container and/or `<BINDING>=<n>` | `20` (wrangler's default) | the entry's `max_instances` |
| `containerSleepAfter` | a duration (`30s`, `10m`, `2h`), for every container and/or `<BINDING>=<duration>` | `10m` (`@cloudflare/containers`' default) | the class's `sleepAfter`. A job container receives no requests, so this is the longest a job runs before it is stopped: set it above your longest job |
| `containerInternet` | `true` or `false`, for every container and/or `<BINDING>=<value>` | `false` | the class's `enableInternet`; `false` lets the container reach only the report host and `containerAllowedHosts` |
| `containerAllowedHosts` | comma-separated `<host>` (every container) or `<BINDING>:<host>` (one), `*.` prefix allowed | none: no allowlist | the class's `allowedHosts`, with the report host added; once a container lists any host, every other host is refused, `containerInternet` included |
| `containerReportHost` | a lowercase host name, at most 50 characters | `jobs.internal` | the host the container POSTs its report to over `http`; the class's outbound handler answers it inside the Worker, so the request never leaves Cloudflare |
| `containerDoneEvent` | letters, digits, `-` and `_`, at most 59 characters | `container-done` | the Workflow event a report is sent as, `<event>-<job id>` |
| `containerEnvPrefix` | capitals, digits and `_`, starting with a letter | `JOB_` | the variables the container starts with: `<prefix>RUN_ID`, `<prefix>ID`, `<prefix>WORKFLOW`, `<prefix>REPORT_URL` |
| `containersDir` | lowercase directory name | `containers` | where the default Dockerfiles are seeded, under `apps/backend` |

```sh
anbase add backend-workers \
  --answer backend-workers.environments=dev,prd \
  --answer 'backend-workers.workflows=JOBS=app-jobs#DurableJobs' \
  --answer backend-workers.durableObjects=RENDERER=Renderer \
  --answer backend-workers.containers=RENDERER \
  --answer backend-workers.containerInstanceTypes=standard-2 \
  --answer backend-workers.containerSleepAfter=2h
```

What lands in `apps/backend`:

| File | Owner | Content |
|---|---|---|
| `wrangler.jsonc` | anbase, key by key | `"containers": [{ "class_name": "Renderer", "image": "./containers/renderer/Dockerfile", "instance_type": "standard-2", "max_instances": 20 }]` at the top level and in `env.dev`/`env.prd`, plus the Durable Object binding and its `new_sqlite_classes` migration (above). `containers` entries are anbase's one by one, by `class_name`, and field by field: keys you add to anbase's entry (`image_vars`, `rollout_step_percentage`, `constraints`) stay, and an entry for another class stays |
| `src/lib/container-jobs.ts` | anbase, regenerated while unedited | `runRendererJob(ctx, options)`, `containerReportHandlers(binding)`, `CONTAINER_SETTINGS`, `CONTAINER_JOB_ENV`, `CONTAINER_WORKFLOWS`, `ContainerJobReport` |
| `src/lib/durable-objects.ts` | anbase | also `export { ContainerProxy } from "@cloudflare/containers";`, which outbound handlers need in the Worker's main module |
| `src/objects/renderer.ts` | the project, seeded once | `class Renderer extends Container<WorkerBindings>`: a static block assigns `Renderer.outboundByHost = containerReportHandlers("RENDERER")`, and `sleepAfter`, `enableInternet` and `allowedHosts` read `CONTAINER_SETTINGS.Renderer`, so answer changes reach it |
| `containers/renderer/Dockerfile`, `containers/renderer/job.ts` | the project, seeded once (default image only) | `FROM oven/bun:1.4.2-alpine` running `job.ts`, which does its work and POSTs `{ runId, jobId, workflow, ok, output }` to `$JOB_REPORT_URL` |
| `package.json` | - | `@cloudflare/containers` `0.3.7`, exact |

Start a container from a Workflow job, in the seeded jobs file:

```ts
// apps/backend/src/jobs.ts
import type { AnyDurableJob, DurableJob } from "@anbase/durable";
import { runRendererJob } from "./lib/container-jobs";

const HOUR_MS = 60 * 60 * 1000;

export const renderJob: DurableJob<{ videoId: string }> = {
  name: "render-video",
  async handler(ctx) {
    const report = await runRendererJob(ctx, {
      id: "render",
      timeoutMs: 2 * HOUR_MS,
      envVars: { VIDEO_ID: ctx.input.videoId },
    });
    if (report === null || !report.ok) {
      await ctx.step.run("mark-failed", () => markFailed(ctx.input.videoId));
    }
  },
};

export const workflowJobs = {
  DurableJobs: [renderJob],
} satisfies Record<string, readonly AnyDurableJob[]>;
```

`run<Class>Job(ctx, options)` (checked: typechecks against `wrangler types` and bundles with `wrangler deploy --dry-run --containers-rollout=none`):

| Option | Type | Default | Effect |
|---|---|---|---|
| `id` | letters, digits, `-` and `_`, at most 40, unique within the run | required | names the steps (`<id>-start`, `<id>-done`, `<id>-stop`), the event (`<containerDoneEvent>-<id>`) and the container instance (`<workflow>:<runId>:<id>`) |
| `timeoutMs` | 1,000 to 31,536,000,000 ms | required | how long the step waits for the report; then it resolves `null` |
| `envVars` | `Record<string, string>` | none | more variables for the container, next to `CONTAINER_JOB_ENV` |
| `workflow` | one of `CONTAINER_WORKFLOWS` | the first: `durableWorkflow`, else the first `workflows` binding | the Workflow the job runs in, which the report goes to |
| `stopOnTimeout` | boolean | `true` | destroys the container when the wait times out |

It resolves to the container's `ContainerJobReport` (`{ ok, output?, error? }`), or `null` on timeout. How the report reaches the run:

1. The step `<id>-start` calls the instance's `start({ envVars })` over RPC: a container needs no listening port for this.
2. The container POSTs JSON to `http://<containerReportHost>/`; `@cloudflare/containers` routes it to the class's `outboundByHost` handler, in the Worker, with every binding.
3. The handler recomputes the instance id from the body's `workflow`, `runId` and `jobId` and refuses the report unless it is the calling container's own, so a container can only report for the job that started it. Then it calls `sendEvent` on that Workflow, and the waiting step resolves.

| The container sends | The handler answers |
|---|---|
| a valid report from the container the job started | `204`, and the step resolves with `{ ok, output, error }` |
| a body that is not JSON, or lacks `runId`, `jobId`, a known `workflow` or a boolean `ok` | `400` |
| a report naming another run, Workflow or job | `403` |
| a method other than `POST` | `405` |
| a report for a run that ended (`complete`, `errored` or `terminated`, so the wait timed out or the run finished) | `409`: do not retry |
| any other failure to deliver (the instance could not be read, the event was refused) | `502`: the container may retry |
| a body over 1 MiB (Workflows' event payload limit), read up to the limit whatever `Content-Length` says | `413` |
| a `Content-Length` that is not a whole number | `400` |

Checked: the generated helper and handler run in a test (the answers above), and a generated project typechecks against `wrangler types` and bundles. Not run on a live account or under `wrangler dev`, which needs Docker with buildx.

Adopting it in an existing project:

```sh
anbase upgrade backend-workers --answer backend-workers.durableObjects=RENDERER=Renderer \
  --answer backend-workers.containers=RENDERER          # dry run
anbase upgrade backend-workers --answer backend-workers.durableObjects=RENDERER=Renderer \
  --answer backend-workers.containers=RENDERER --apply
cd apps/backend && bun run typecheck && bun run deploy:<env>
```

The dry run lists `wrangler.jsonc` as fast-forward (merged when edited), `container-jobs.ts` as new, the class file and Dockerfile under "Seeded files", and `@cloudflare/containers` under installs. No secret or env var is needed; the first deploy builds and pushes the image with Docker and runs the migration.

Gotchas:

- A long job needs `containerSleepAfter` above its run time: `@cloudflare/containers` stops a container after `sleepAfter` without requests, and nothing sends a job container requests.
- An evicted container (Cloudflare gives no minimum runtime, and stops one with SIGTERM, then SIGKILL up to 15 minutes later) does not report: the step resolves `null` at `timeoutMs`. Make the job resumable with a checkpoint (see the `anbase-durable` skill, "Checkpoint and resume for long jobs"), and start it again from the job.
- `containerAllowedHosts` gates the report host too, which anbase adds for you; a host you add by hand to `allowedHosts` in the class file replaces the generated list.
- Dropping a binding from `containers` removes its `containers` entries and `container-jobs.ts` (while unedited), and warns: the class file still extends `Container` and imports the deleted helpers, so change it to extend `DurableObject` from `cloudflare:workers` or remove the class (see "Migrations only grow" above). `@cloudflare/containers` is uninstalled once nothing imports it.
- The generated code never calls `containerFetch`, whose 0.3.7 release rewrites the first `https:` in an `http:` URL; if your class adds `containerFetch`, do not pass an absolute `http:` URL with an unencoded `https:` in it.
- The image build and push in CI, and Terraform for Containers, are not generated: `wrangler deploy` builds and pushes the image with the local Docker.

## Direct uploads

The `storage` module's `directUploads` answer gives the backend presigned PUTs and multipart uploads straight to the bucket (`@anbase/storage`'s `s3SignedUploads`, see `anbase-storage`), so a browser uploads a file of any size without it passing through the backend, which on Workers would stop at a 100 MB request body. The bucket's CORS rule belongs to the `terraform` module (`terraform.r2Cors` and `terraform.r2CorsExposeHeaders`, see `anbase-terraform`).

| Answer | Type | Default | Effect |
|---|---|---|---|
| `storage.directUploads` | boolean | `false` | `apps/backend/src/lib/storage.ts` also exports `uploads()`: a `DirectUploadStore` built on first use from the same `S3_*` settings. With `backend-workers`, the R2 binding store also presigns its GETs through it |

```sh
anbase add storage --answer storage.directUploads=true
anbase upgrade terraform --answer 'terraform.r2Cors=dev:<bucket>:PUT:https://app.example.com' \
  --answer terraform.r2CorsExposeHeaders=dev:<bucket>:ETag \
  --answer terraform.r2CorsHeaders=dev:<bucket>:content-type --apply   # with the terraform module; then terraform apply
```

With `terraform` applied and `directUploads` on, a root that creates the storage bucket with no `r2Cors` rule allowing `PUT`, no `ETag` in `r2CorsExposeHeaders`, or no `content-type` in `r2CorsHeaders`, warns naming the exact `--answer` to add.

```ts
// apps/backend/src/routes/app.ts
import { Elysia, t } from "elysia";
import { uploads } from "../lib/storage";

export const appRoutes = new Elysia({ name: "appRoutes" }).post(
  "/uploads",
  async ({ body }) =>
    uploads().presignPut(`videos/${crypto.randomUUID()}`, 900, {
      contentType: body.type,
      contentLength: body.size,
    }),
  { body: t.Object({ type: t.String(), size: t.Integer({ minimum: 0 }) }) },
);
```

The browser then `fetch(url, { method: "PUT", headers, body: file })` (the browser sets `Content-Length` itself). For files over 5 GiB, or to resume, use `createMultipartUpload`, `presignUploadPart` per part, then `completeMultipartUpload` (see `anbase-storage`). The server picks the key and remembers which caller an upload id belongs to; never presign a key or complete an upload id the client chose.

On the Worker the `S3_*` values come from the Worker's environment: set `S3_BUCKET` and `S3_ENDPOINT` (`https://<account-id>.r2.cloudflarestorage.com`) as vars and `S3_ACCESS_KEY_ID`/`S3_SECRET_ACCESS_KEY` as secrets (`wrangler secret put`), per environment. `S3_BUCKET` must be the bucket that environment's R2 binding names: the binding cannot say which bucket it is, so nothing checks it, and the module warns when `r2Buckets` names more than one. For R2 the keys are an R2 API token's id and the SHA-256 of its value; give the token Object Read & Write on that bucket only (`terraform`'s "An S3 key for one bucket"). With the default answers, `storage.ts` is exactly what earlier versions generated.

Adopting it in an existing project:

```sh
anbase upgrade storage --answer storage.directUploads=true          # dry run: storage.ts fast-forward, a range bump for @anbase/storage
anbase upgrade storage --answer storage.directUploads=true --apply
```

`anbase add storage --force --answer storage.directUploads=true` switches an unedited `storage.ts` too; an edited one is left alone with a warning (add the `uploads()` function by hand). Without the terraform module, set the bucket's CORS with `wrangler r2 bucket cors set <bucket> --file cors.json`, the file from `directUploadCors` (see `anbase-storage`).

Gotchas:

- Presigned URLs work only on the S3 API host, never on an R2 custom domain.
- A browser upload fails CORS until the rule is on the bucket (Cloudflare notes it can take up to 30 seconds to apply).

## Email

The `email` module writes `apps/backend/src/lib/email.ts`, which exports one
`email` port (`@anbase/email`, see the `anbase-email` skill) built from the
project's environment. Use it for transactional mail from the backend; the
`auth` module's sign-in mail goes through it once both are applied.

```sh
anbase add email
```

```ts
import { email } from "./lib/email";

await email.send({ to, subject: "Your code", html, text });
```

### Choosing a provider

`EMAIL_PROVIDER` picks the adapter at startup, and only the chosen
provider's variables are required: a missing or blank one stops the backend
at startup with `Invalid environment configuration - <VAR>: ...`, instead of
failing on the first send.

| `EMAIL_PROVIDER` | Sends through | Requires | Optional |
|---|---|---|---|
| `logging` (default, also when unset) | nothing: logs `to` and `subject` | - | - |
| `cloudflare` | Email Service REST API | `EMAIL_FROM_ADDRESS`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_EMAIL_API_TOKEN` | `EMAIL_FROM_NAME`, `EMAIL_TIMEOUT_MS` (a positive whole number; blank uses `@anbase/email`'s 10000) |
| `cloudflare-binding` | the backend Worker's `send_email` binding, no API token | `EMAIL_FROM_ADDRESS` | `EMAIL_FROM_NAME` |

`cloudflare-binding` exists only in the Worker variant of `email.ts` (below);
the Bun-only file rejects it as an unknown provider, and the Bun entry of a
Worker project refuses it at startup (`EMAIL_PROVIDER=cloudflare-binding
sends only inside a backend Worker request`), since only a Worker request
has the binding. Set it in the Worker's `vars` (or `.dev.vars`) and keep
`logging` or `cloudflare` in the root `.env` the Bun entry reads.

### Your own hooks, plugins and adapters

`email.ts` reads the seeded `apps/backend/src/lib/email-app.ts` (answers
`email.extensionFile`, default `email-app`, and `email.extensionExport`,
default `appEmail`), which anbase writes once and never changes. Put the
project's changes there instead of editing `email.ts`:

```ts
// apps/backend/src/lib/email-app.ts
import type { EmailPort, EmailProjectExtension } from "@anbase/email";
import type { Logger } from "@anbase/logger";

function devLogEmailAdapter(logger: Logger): EmailPort {
  return {
    async send({ to, subject }) {
      logger.info({ subject }, "email not sent (development)");
      return { messageId: null };
    },
  };
}

export const appEmail: EmailProjectExtension = {
  hooks: { afterSend: (_result, event) => metrics.sent(event.provider ?? "project") },
  overrides: {},
  plugins: [],
  adapters: { "development-log": devLogEmailAdapter },
};
```

| Field | Effect |
|---|---|
| `hooks`, `overrides`, `plugins` | wrap every send, built-in or project adapter alike: `beforeSend`, `afterSend`, `onError`, the `send` override (see the `anbase-email` skill's "Extension points") |
| `adapters` | `EMAIL_PROVIDER=<name>` selects `adapters[name](logger)`; the built-in providers' variables are then not read. A name a built-in provider uses (`logging`, `cloudflare`, `cloudflare-binding`) stops the backend at startup with `InvalidEmailConfigError` |

Checked by running the generated `email.ts` (Bun and Worker variants) with
`EMAIL_PROVIDER=development-log` against an adapter like the one above: the
send went to it and an `afterSend` hook saw it, while an unset
`EMAIL_PROVIDER` still used `logging` and `EMAIL_PROVIDER=smtp` still
failed at startup.

`email.extensionFile=` (empty) writes no seeded file, and `email.ts` is
byte for byte what `email` 0.3.1 wrote.

Changing the answers later (`anbase add email --force --answer ...`, or
`anbase upgrade email --answer ... --apply` in a managed project):

| Change | Unedited extension file | Edited extension file |
|---|---|---|
| `extensionExport` renamed | rewritten with the new export | refused before anything is written, naming the file and the export it lacks: rename the export in the file first, or pass the name it exports |
| `extensionFile` renamed | old file deleted, new one seeded | old file kept with a `REMOVED_FILE_KEPT` warning (move its code, then delete it); new one seeded |
| `extensionFile=` (off) | file deleted | file kept with a `REMOVED_FILE_KEPT` warning |

A name a file without the seed's `EmailProjectExtension` import already
holds, or a directory, is refused before anything is written.

`anbase remove email` keeps the extension file like every seeded file and
warns `MANUAL_STEP`: it still imports `@anbase/email`, which the removal
uninstalls, so delete it once nothing uses it. With `--seeded delete` the
file is deleted and there is no warning, unless the project adopted it
(the removal keeps an adopted file, and then warns).

### Sending through a Worker binding

With `backend-workers` applied, `email.sendEmailBinding` adds a `send_email`
binding to the backend Worker, so production needs no Email Service API
token:

```sh
anbase add backend-workers --answer backend-workers.environments=dev,prd
anbase add email --answer email.sendEmailBinding=EMAIL \
  --answer email.allowedSenderAddresses=noreply@example.com
```

| Answer | Type | Default | Effect |
|---|---|---|---|
| `email.sendEmailBinding` | empty, or a binding name (letters, digits, underscores) | empty: no binding | the `send_email` binding written into the top level and every `env.<e>` block of `apps/backend/wrangler.jsonc` (wrangler does not inherit it), typed `SendEmailBinding` on `WorkerBindings` |
| `email.allowedSenderAddresses` | comma-separated `<address>` and `<env>:<address>` | empty: any address on an onboarded domain | the binding's `allowed_sender_addresses`; bare entries apply to the top-level Worker and to every environment without entries of its own |
| `email.allowedDestinationAddresses` | same | empty: no restriction | the binding's `allowed_destination_addresses`, e.g. for an alerts-only Worker |
| `email.sendEmailRemote` | a bare `true`/`false` and/or `<env>:true`/`<env>:false`, comma-separated | `false` | writes `remote: true`, so `wrangler dev` sends real mail instead of storing it in the local simulator; a bare value applies to the top-level Worker and every environment without its own, e.g. `false,stg:true` sends for real only under `wrangler dev --env stg`. Each `<env>` must be one of `backend-workers.environments`. A project recorded with the old `true`/`false` keeps working |

What the apply writes:

- `wrangler.jsonc`:
  `"send_email": [{ "name": "EMAIL", "allowed_sender_addresses": ["noreply@example.com"] }]`
  at the top level and in each environment.
- `src/lib/bindings.ts`: `EMAIL: SendEmailBinding` and the layer
  `(next) => runWithEmailBinding(next, workerEnv<WorkerBindings>().EMAIL)`.
- `src/lib/email.ts`, the Worker variant, while it is still as generated:
  `email` is a request-scoped port (`@anbase/email/request-scope`), and
  `runWithEmailBinding` scopes a binding-backed port to each request when
  `EMAIL_PROVIDER=cloudflare-binding`; any other provider keeps its one
  port per process. Removing `backend-workers` (or the answer) puts the
  plain file back, again only while unedited.

Every answer is checked before anything is written: restrictions without a
binding name (`email: allowedSenderAddresses, allowedDestinationAddresses
and sendEmailRemote configure the send_email binding; name it with --answer
email.sendEmailBinding=<name> first.`), an environment `backend-workers`
does not list, or a name another binding already uses (`Worker binding
BUCKET is declared twice.`). Without `backend-workers`, the answer is
recorded and the apply warns that it takes effect once `backend-workers` is
applied.

### Adopting it in an existing project

```sh
anbase upgrade email                                              # dry run
anbase upgrade email --apply                                      # schema per provider, EMAIL_TIMEOUT_MS
anbase upgrade email --answer email.sendEmailBinding=EMAIL --apply # the Worker binding
```

On disk: `email.ts` fast-forwards (or merges your edits), `.env.example`
gains `EMAIL_TIMEOUT_MS=`, and with the binding answer `wrangler.jsonc` and
`bindings.ts` change as above. No secret or migration is needed; with
`cloudflare-binding`, set `EMAIL_PROVIDER` and `EMAIL_FROM_ADDRESS` in the
Worker's `vars` and remove `CLOUDFLARE_EMAIL_API_TOKEN` from its secrets.
The upgrade raises `@anbase/email` in `apps/backend` to the version with
the timeout and binding adapter.

From `email` 0.4.0, the same `anbase upgrade email --apply` writes
`email-app.ts` once (listed under "Seeded files") and moves an unedited
`email.ts` to read it; an edited one merges or conflicts as usual. Move any
hand edit of `email.ts` (an extra provider, a wrapper) into `email-app.ts`
afterwards. To keep the old file instead, pass `--answer
email.extensionFile=`. A create-once project gets the steps under "Changes
to make by hand".

Gotchas:

- Before `email` 0.2.0 an empty `CLOUDFLARE_EMAIL_API_TOKEN` with
  `EMAIL_PROVIDER=cloudflare` started fine and failed on the first send.
  It now stops the backend at startup: set the variables, or keep
  `EMAIL_PROVIDER=logging`, before upgrading an environment.
- `EMAIL_FROM_NAME=` (blank) sends no display name; it used to send an
  empty one.
- anbase owns one `send_email` entry: the one named by
  `email.sendEmailBinding`, at the top level and in each environment it
  lists. Every entry under another name is yours and is kept on every
  rewrite, in its place. An entry you wrote under the answer's name is
  replaced by anbase's.
- Changing the answer (`anbase add email --force --answer
  email.sendEmailBinding=MAILER`, or `=` to clear it) removes the entry the
  manifest recorded before and writes the new one; `anbase remove email`
  removes the recorded one. Your entries stay in both cases, and so does an
  entry under anbase's name in an `env` block `backend-workers` does not
  list (since `email` 0.3.1; before, it was removed there too).
- A change to anbase's entry edits that entry alone, field by field: your
  entries in the `send_email` list, and the comments and layout around
  them, stay as they are (earlier CLIs wrote the list back as one value
  and dropped its comments). The same holds for every list
  `backend-workers` owns entry by entry (`services`, `workflows`,
  `containers`, `durable_objects.bindings`). Comments inside anbase's own
  entry go when the answer removes or renames it.
- A second binding (an alerts-only Worker binding, say) is written by hand
  under its own name, e.g. `{ "name": "ALERTS", "destination_address":
  "ops@example.com" }`, in the top level and in every `env.<e>` block
  (wrangler does not inherit `send_email`), and read with
  `workerEnv<WorkerBindings>().ALERTS` through `cloudflareBindingEmailAdapter`.
  The module answers cover one binding only.
- `anbase upgrade` compares `send_email` as one value: with your own entries
  in the list, a change to anbase's entry there is a conflict to settle with
  `--take`/`--keep`, or apply it with `anbase add email --force`.
- A sender outside `allowedSenderAddresses`, or on a domain not onboarded
  to Email Service, fails with `EmailBindingSendError` and a `code` such as
  `E_SENDER_NOT_VERIFIED`; see the `anbase-email` skill for destination
  limits on the account's plan.

## Generating a resource

`anbase generate resource <name>` writes one CRUD resource for a table:
list, get, create, update and delete routes, guarded by the session guard,
on the `@anbase/resource` package (see the `anbase-resource` skill). The
files are thin calls into the package and belong to the project from the
moment they are written; fixes arrive with `@anbase/resource` updates. Use
it for a table a session reads and writes through the API; write a route by
hand for anything that is not one row in one table. It needs the `db` and
`backend` modules (`MISSING_DEPENDENCY` names the `anbase add` to run).

```sh
anbase generate resource note \
  --answer 'resource.fields=title:text,body:text?,dueAt:timestamp?:index' \
  --answer resource.scope=account_id --dry-run --json   # the plan, writes nothing
anbase generate resource note \
  --answer 'resource.fields=title:text,body:text?,dueAt:timestamp?:index' \
  --answer resource.scope=account_id --yes
cd packages/db && bun run db:generate && bun run db:migrate
cd ../../apps/backend && bun run test
```

What lands on disk (`note`, default answers):

| Path | Content |
|---|---|
| `packages/db/src/schemas/note.ts` | the `notes` table (`primaryId()`, the scope column, the fields, `...timestamps`, `...softDelete` with `softDelete=true`), a keyset index on `(scope, created_at, id)`, one per `index`/`unique` field, and `export type Note` |
| `packages/db/src/schemas/index.ts` | gains `export * from "./note";` |
| `apps/backend/src/features/note/schemas.ts` | `noteSchemas = createResourceSchemas(notes, { managed })` |
| `apps/backend/src/features/note/repository.ts` | `noteRepository = createDrizzleRepository(() => database.db, notes, {...})` |
| `apps/backend/src/features/note/service.ts` | `noteService = createResourceService(noteRepository, { name: "note" })`; hooks go in a third argument |
| `apps/backend/src/features/note/routes.ts` | `createNoteRoutes(session = resourceSession)` and `noteRoutes`, served at `path` |
| `apps/backend/src/features/note/service.test.ts`, `routes.test.ts` | tests against the project's database (`tests`) |
| `apps/backend/src/features/session.ts` | the session guard every resource shares, written with the first resource only (below) |
| `apps/backend/src/routes/index.ts` | gains `import { noteRoutes } from "../features/note/routes";` and `.use(noteRoutes)` |
| `apps/backend/package.json` | `bun add` of `@anbase/resource`, the db package, `drizzle-orm`, `drizzle-zod` and `zod` where not declared (a declared `@anbase/*` range below what the files import is raised, unless pinned); a `test` script, `bun --env-file=../../.env test`, when there is none |
| `.anbase/manifest.json` | `resources.note`: `{ generator: "resource", version, generatedAt, answers }`; a manifest recording resources is written as version 4, above the version 3 every earlier CLI reads, so an older CLI refuses it (`MANIFEST_UNSUPPORTED`) rather than drop the record: every machine and CI job needs a CLI that knows resources |

Then the project's own biome formats the written files. `anbase list`
lists the generator with every answer below (`data.generators`), and
`anbase doctor` reports each recorded resource whose files are gone
(`RESOURCE_FILES_MISSING`).

The plan carries `data.warnings`: `RESOURCE_SHARED_ROWS` when the resource
has no scope and serves update or delete, since every caller those routes
admit can then change every row; the message names who (any signed-in
caller for a `session` route, anyone for a `public` one). The default
`scope=none` with every operation does this; `operations=list,get,create`
does not. Human output prints it as a `warn` line.

| Answer | Type | Default | Effect |
|---|---|---|---|
| `resource.fields` | comma-separated `<name>:<type>[?][:unique][:index][:default=<value>]` | required | the columns besides id, scope and timestamps. `<name>` camelCase (the column is its snake_case), `<type>` one of `text`, `integer`, `boolean`, `timestamp`, `uuid`, `jsonb`; `?` makes it nullable; `unique` and `index` add an index (on the scope too when scoped); `default=` takes letters, digits, spaces and `. _ -` for text, a whole number, `true`/`false`, `now` for a timestamp, `random` for a uuid, nothing for jsonb. `id`, `createdAt`, `updatedAt`, `deletedAt` and the scope are taken |
| `resource.plural` | camelCase | `<name>s` | the table export (`notes`) and, in snake_case, the table (`notes`, `blog_posts`) |
| `resource.path` | snake_case segments, no trailing slash | `/api/<plural in snake_case>` | where the collection is served; not under `/api/auth`, `/api/webhooks` or the auth published prefix |
| `resource.scope` | `none` or a snake_case column | `none` | a `text not null` column every query filters on, set from the session guard's scope, never from the body. Always `text`, since better-auth ids are text; for a `uuid` scope, change the column in the table file (yours) before `db:generate` |
| `resource.id` | `uuid` | `uuid` | the primary key, a UUID Postgres generates |
| `resource.timestamps` | boolean | `true` | `createdAt`/`updatedAt`; lists order newest first by `(created_at, id)`, else by id |
| `resource.softDelete` | boolean | `false` | a `deletedAt` column: delete sets it and the row is never read again |
| `resource.operations` | comma-separated `list,get,create,update,delete` | all five | the routes served |
| `resource.guards` | `session`, `public`, or `<operation>:<guard>` entries | `session` | who may call each operation; an operation not named is `session`. `public` is refused on a scoped resource |
| `resource.pagination` | `keyset` | `keyset` | lists page by an opaque `cursor` |
| `resource.pageSize` | integer 1-1000 | `20` | rows when the request names no `limit` |
| `resource.maxPageSize` | integer 1-1000, at least `pageSize` | `100` | the most rows a list returns |
| `resource.layout` | `feature` | `feature` | one directory per resource under `dir` |
| `resource.tests` | `route,service`, either one, or `off` | `route,service` | the generated tests |
| `resource.dir` | lowercase directory under `apps/backend/src` | `features` | where the feature directories and `session.ts` go |

The session guard. Every generated route but a `public` one goes through
`resourceSession` in `apps/backend/src/<dir>/session.ts`, a `sessionGuard`
from `@anbase/elysia`, written once and then the project's:

- With the `auth` module applied, it reads better-auth's session
  (`auth.api.getSession`) and, with `auth.organizations`, takes
  `activeOrganizationId` as the scope, after checking on every request that the
  caller is still a member of it. Without organizations every session
  has no scope, so scoped routes answer 403 until `scopeOf` returns one.
- Without `auth`, `resolveResourcePrincipal` returns `null`, so every
  guarded route answers 401 `unauthenticated` until you make it read your
  sessions or tokens. That is deliberate: a generated API is closed until
  you say who may call it.

The tests run against `DATABASE_URL` (migrate first): they create rows in
a random scope, exercise every served route through the test guard they
build from test headers (with a `unique` field, a duplicate answers 409),
and delete their rows afterwards. In CI they need
the same Postgres the `github-actions` module's ci job starts.

Refusals, each with nothing written:

| Code | When |
|---|---|
| `RESOURCE_EXISTS` | the manifest records the name, another resource has the plural or path, or a target file exists (`data.existing` lists them; the shared `session.ts` and the barrels are not targets) |
| `MISSING_DEPENDENCY` | `db` or `backend` is not applied; `next` holds the `anbase add` |
| `INVALID_ANSWER` | an answer refused, naming it (`--answer resource.guards: create cannot be public on a scoped resource ...`), or an index name over Postgres' 63 characters |
| `RENDER_REFUSED` | `routes/index.ts` no longer exports its `new Elysia()` chain, the schemas barrel is gone, or `<dir>/session.ts` exists without exporting `resourceSession` (another file of yours at that path): `hint` says which to fix |
| `INVALID_FLAG_VALUE` (exit 2) | the name is not camelCase |
| `COMMAND_FAILED` | the install failed: the files this run wrote are deleted and the barrels and `apps/backend/package.json` put back; `bun.lock` is left to bun, so run `bun install` if the failed `bun add` touched it |

Gotchas:

- The routes are mounted as plain Elysia instances, so an Eden Treaty
  client does not see their types.
- The generator writes the table, never SQL: `bun run db:generate` writes
  the migration. Generate after rebasing, one `db:generate` per branch, or
  two branches' migrations collide.
- Removing a resource is by hand for now: delete its files, the two barrel
  lines and its `resources` entry; the next `db:generate` writes the
  `DROP TABLE`.

## Component registry

Some UI components carry a real third-party dependency (`sonner`, `@base-ui/react`,
`input-otp`, `cmdk`, `react-day-picker`, `react-resizable-panels`,
`embla-carousel-react`, `recharts`, `react-phone-number-input`) that most
consumers don't need. Bundling all of them into `@anbase/components`
would make every project install every one of those libraries whether it uses
that component or not. Instead these ship shadcn-style: `anbase component add
<name>` copies the component's source straight into the consumer's own
`apps/client/src/components/ui/` and `bun add`s only that component's own npm
packages - the consumer then owns and edits the file like any other app code.

Each package is installed at the range the copied source was checked
against, never unversioned and never the latest release: `anbase component
add <name> --dry-run --json` returns the exact `bun add` specs in
`data.dependencies`. A package the project already declares keeps its own
range (listed in `data.declared`), so an older major stays until you move
it: `anbase component add calendar --force --dependency
react-day-picker@<range>` overwrites the copied file and installs the range
you name, or `bun add` it yourself.

**Four of them are also importable, and that is the default:** `sonner`,
`input-otp`, `chart` and `resizable` ship as `@anbase/components/toast`,
`/input-otp`, `/chart` and `/resizable`, each library an optional peer
dependency the consumer installs itself (see the `anbase-components` skill).
Import them from there so fixes arrive with a version bump; reach for
`anbase component add` only when the project wants a local copy to edit, or
for the items with no subpath (`drawer`, `command`, `calendar`, `carousel`,
`phone-input`, `combobox`, the auth screens).

- `src/registry/types.ts` - `RegistryItem` (`id`, `dependencies`: plain npm
  package names, never `@anbase/*` bare - wrap in `anbaseSpec()` if a future
  item ever needs one (an item whose only imports are `@anbase/*` packages
  already guaranteed by its `requiresModules` legitimately has an empty
  array - the auth screens below are the first to do this); `requiresModules?:
  BuiltInModuleId[]`: CLI modules beyond `ui` (always checked) this item's
  copied source calls into, e.g. the auth screens declaring `["auth", "forms"]`;
  `files`: `{ target, content }` pairs, `target` relative to `apps/client`).
- `src/registry/items/<name>.ts` - one file per component, `REGISTRY_ITEM_IDS`
  in `src/registry/types.ts` is the closed set. 18 are built. Ten
  `src/components/ui/`-shaped primitives: `sonner`
  (Toaster), `drawer` (Base UI's Drawer, see below), `input-otp`, `command` (cmdk - `CommandDialog`
  built on `@anbase/components`' `DialogRoot`/`DialogContent`), `calendar`
  (react-day-picker v10, day buttons on `@anbase/components`'
  `Button`/`buttonVariants`), `resizable`, `carousel` (embla, Previous/Next
  buttons on `Button`), `chart` (recharts, `ChartConfig` maps a series key to
  a color/label), `phone-input` (react-phone-number-input, the text field
  swapped for `@anbase/components`' `Input`, flag/focus colors themed off
  `@anbase/ui`'s tokens via the library's own CSS custom properties),
  `combobox` (`Combobox` single-select + `MultiSelect` chip multi-select, both
  on cmdk `Command` + `@anbase/components`' `Popover` - `options`/`groups`/
  `loadOptions` is a plain typed prop union rather than a formal port, since
  the variability is small enough a well-typed prop covers it). Each
  re-authored from the library's/shadcn's current real source (`gh api`
  against `shadcn-ui/ui`, or the library's own README for `phone-input`,
  which has no shadcn registry entry to draw from) onto `@anbase/ui`'s tokens
  and `@anbase/components`' exports - never copy-pasted.
  Eight `src/components/auth/`-shaped feature widgets (composed, not
  primitives, so they stay out of shadcn's
  `components/ui/`), all `requiresModules: ["auth"]`, all on
  `useAuthMethod()`/`useAuthConfig()` (`@anbase/auth-ui`) - never
  better-auth directly. Each renders nothing when its method is absent from
  the port or not allowed by the config, so a page can compose all of them
  and let the config decide; labels, validation messages and errors come
  from `useAuthConfig().messages`/`errorMessage`, never literals:
  `sign-in-form`, `sign-up-form` (also `requiresModules: ["forms"]`; on
  success navigate via `resolveRedirect(config.redirect, url)`, which only
  honours the `next` param when the config's `isSafe` passes - it fails
  closed without one), `magic-link-form` (flips to a
  "check your email" state - no separate verify step, the user completes the
  flow by clicking the emailed link), `otp-request-form` (hands the address
  to an `onSent` prop; no anbase-owned step machine), `otp-verify-form`
  (`requires: ["input-otp"]`; the slot count is the config's
  `emailCode.length`, which must match the server's OTP length), `oauth-provider-row` (`providers`
  is a plain prop, never a closed set - `social.start`'s successful call
  self-redirects the browser, so the button only needs a disabled/loading
  state plus an error branch, never a success one; defaults `icon` to
  `@anbase/components`' `GoogleIcon` for provider id `"google"` when the
  caller doesn't supply one - `lucide-react` ships no Google brand mark, but
  its own `Apple` icon already covers `"apple"`, so that one needs no
  default), `passkey-sign-in-button` (`usePasskeySignIn`: the button plus
  the browser's passkey autofill for the page's identifier field, which
  `sign-in-form`, `magic-link-form` and `otp-request-form` mark with
  `usePasskeyAutocomplete`; renders nothing without WebAuthn) and
  `passkey-manager` (`usePasskeys`: list, add with an optional name, delete
  after an inline confirm). The passkey pair needs `auth.passkey=true` (see
  the `anbase-auth-ui` skill's "Passkeys"). These are UX-shape
  prior art from Clerk/WorkOS/AuthKit/`@better-auth-ui`, never ported source -
  see `anbase-auth-ui` for why `@better-auth-ui/react`'s actual components
  were rejected as a porting source (they're deeply coupled to
  `@better-auth-ui/core`'s own engine, not a simple re-theme).
- **`RegistryItem.requires?: RegistryItemId[]`** - other registry items this
  one's copied source imports from (`combobox` importing `./command`, so
  `combobox.requires = ["command"]`). `commands/component.ts` resolves this
  depth-first before writing the requested item: any required item whose
  files aren't already present gets added too (its own `dependencies`
  `bunAdd`'d, its files written), logged as "Added prerequisite ..."; a
  requested item is never treated as a prerequisite; one already present is left untouched, never rewritten over a
  consumer's edits. This is the one cross-item relationship in the registry -
  don't add a second without checking whether it still fits this same
  single-hop-resolution shape (deep chains are supported by the recursion,
  but no item currently needs more than one hop).
- **Fetched through a port, not read directly.** `commands/component.ts`
  depends on `RegistrySource` (`src/registry/source/types.ts`:
  `index()`/`item(id)`), never on `REGISTRY`/`findRegistryItem` from
  `src/registry/` directly. `src/registry/source/local.ts` - the only
  adapter today - answers both straight out of the bundled data, so
  `anbase component add` makes no network call. `RegistrySourceItem.id` is a
  plain `string`, not the local adapter's closed `RegistryItemId` union - a
  port can't assume its data is that adapter's compile-time set, and locking
  it down here would leak that constraint into every future adapter.
- **Bundled, not fetched from a URL.** The items ship inside `@anbase/cli`,
  so `component add` needs no network for the source and an item always
  matches the CLI version that installs it. A fetched adapter (a separate
  package, or an HTTP endpoint) would be a pure add - a new file in
  `src/registry/source/`, one branch in `selectRegistrySource()` - with zero
  change to `commands/component.ts`.
- `anbase component add` refuses with a pointer to `anbase add ui` if the
  `ui` module isn't in `.anbase/manifest.json` - `@anbase/ui`'s tokens and
  `cn()` are what these copied files import, and without them the component
  renders unstyled with no error, the same trap `tailwind-source.ts` guards
  against for the `ui` module itself.
- **Registry components are never recorded in `.anbase/manifest.json`.** The
  whole point is the consumer edits the copied file afterward; a manifest
  entry would let `remove` clobber those edits and confuse `doctor`'s
  version-drift detection. `anbase add`/`remove` and `anbase component add`
  are two genuinely separate mechanisms - don't conflate them.
- `anbase component add` is its own verb, never folded into `anbase add`:
  `forms`/`ui`/`theme`/`query`/`email`/`cache`/`storage` are all live module
  ids that would collide with plausible component names, and a miss falling
  through to the registry would silently turn a typo into a network call
  instead of `add`'s existing helpful "Unknown module" error.
- `tests/versions.test.ts` extends the same bare-`@anbase/*`-spec scan to
  every registry item's `dependencies` field, and
  `tests/registry.test.ts` extends `packages/components/tests/variants.test.ts`'s
  interpolated-class-prefix scan to `src/registry/items/` - a class built by
  fusing a variant prefix onto an interpolated token constant (rather than
  writing the whole class as a literal) never appears whole in the copied
  file, so Tailwind never generates it and the component silently renders
  with that one utility missing. `tests/registry-source.test.ts` covers the
  `local` adapter; `tests/component.test.ts` injects a fake `RegistrySource`
  via `componentAddCommand`'s `source` option rather than hitting the real
  bundled data, so it can assert the happy path (files written, manifest
  untouched) without depending on what's actually in the registry.

### The `drawer` item

A bottom sheet (or a panel from any edge) the user can drag away. Use it on
touch-first screens: a filter sheet, a mobile action menu. For a side panel
with no gesture, use `@anbase/components`' `Sheet`, which needs no extra
package.

It is built on Base UI's Drawer (`@base-ui/react/drawer`, installed at
`^1.9.0`): a modal dialog (focus moves in and is trapped, the page behind is
hidden from assistive technology and scroll-locked, Escape and an outside
press close it, focus returns to the trigger), swipe-to-dismiss in the
direction the panel sits, and snap points for bottom sheets.

```sh
anbase component add drawer
```

```tsx
import { Button } from "@anbase/components";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";

<Drawer>
  <DrawerTrigger render={<Button variant="outline" />}>Filters</DrawerTrigger>
  <DrawerContent>
    <DrawerHeader>
      <DrawerTitle>Filters</DrawerTitle>
      <DrawerDescription>Narrow the list.</DrawerDescription>
    </DrawerHeader>
    <DrawerFooter>
      <DrawerClose render={<Button />}>Done</DrawerClose>
    </DrawerFooter>
  </DrawerContent>
</Drawer>
```

Exports: `Drawer`, `DrawerTrigger`, `DrawerPortal`, `DrawerClose`,
`DrawerOverlay`, `DrawerGrabber`, `DrawerContent` (+ `DrawerContentProps`),
`DrawerHeader`, `DrawerFooter`, `DrawerTitle`, `DrawerDescription`. Every
part takes `className`; on the Base UI parts it may also be a function of the
part's state (`(state) => string`). `Drawer` takes every Base UI `Drawer.Root`
prop: `open`/`defaultOpen`/`onOpenChange(open, details)`, `modal`,
`snapPoints`/`snapPoint`/`onSnapPointChange`, `disablePointerDismissal`.

| Prop | On | Type | Default | Effect |
|---|---|---|---|---|
| `swipeDirection` | `Drawer` | `"down" \| "up" \| "left" \| "right"` | `"down"` | Which edge the panel sits on and the drag direction that dismisses it |
| `showOverlay` | `DrawerContent` | `boolean` | `true` | Render the dimming overlay (`bg-overlay/80`, fades as the panel is dragged) |
| `overlayClassName` | `DrawerContent` | `string` | - | Merged onto the overlay |
| `showGrabber` | `DrawerContent` | `boolean` | `true` | The grab bar (`DrawerGrabber`, `data-slot="drawer-grabber"`), shown only on a `down` sheet; `aria-hidden` |
| `bodyClassName` | `DrawerContent` | `string` | - | Merged onto the scrolling body (`data-slot="drawer-body"`, `flex min-h-0 flex-1 flex-col overflow-y-auto`) |
| `container` | `DrawerContent` | element, shadow root or ref | `document.body` | Where the portal renders |
| `initialFocus` / `finalFocus` | `DrawerContent` | Base UI's | first tabbable / the trigger | Where focus goes on open and close |

Visual knobs, read with a fallback, so set them on any ancestor (or `:root`)
only to change them:

| Token | Default | Controls |
|---|---|---|
| `--drawer-max-height` | `80%` (of the viewport) | `up`/`down` panel height cap |
| `--drawer-width` | `75%` | `left`/`right` panel width |
| `--drawer-max-width` | `24rem` (from `sm`) | `left`/`right` width cap |
| `--drawer-grabber-width` | `100px` | grab bar width |
| `--drawer-duration` | `450ms` | open/close transition |
| `--drawer-easing` | `cubic-bezier(0.32,0.72,0,1)` | its easing |
| `--drawer-release-duration` | `400ms` | close after a swipe, scaled by the swipe's speed |

Colours, border width and radius come from `@anbase/ui`'s `--background`,
`--overlay`, `--muted`, `--border-width` and `--radius`. Motion is off under
`prefers-reduced-motion`.

**Moving off the older vaul-based copy.** Earlier releases copied a drawer on
`vaul` (which its author declared unmaintained). The part names are the same;
re-run `anbase component add drawer --force` (it overwrites your copy), then
`bun remove vaul` if nothing else imports it, and change call sites:

| vaul copy | This copy |
|---|---|
| `<Drawer direction="bottom">` (`top`/`left`/`right`) | `<Drawer swipeDirection="down">` (`up`/`left`/`right`) |
| `<DrawerTrigger asChild><Button /></DrawerTrigger>` (also `DrawerClose`) | `<DrawerTrigger render={<Button />}>Label</DrawerTrigger>` |
| `onOpenChange(open)` | `onOpenChange(open, details)`; `details.reason` says why |
| `group-data-[vaul-drawer-direction=bottom]/drawer-content:*` | `group-data-[swipe-direction=down]/drawer-content:*` |
| `dismissible={false}` | `disablePointerDismissal` stops outside presses; to refuse a swipe or Escape too, call `details.cancel()` in `onOpenChange` for that `details.reason` (`"swipe"`, `"escape-key"`) |
| `shouldScaleBackground` | Base UI's `Drawer.Provider`/`Drawer.Indent`/`Drawer.IndentBackground`, imported from `@base-ui/react/drawer` (the copy does not wrap them) |
| `handleOnly` | no equivalent |

Gotchas:

- With a mouse, a drag starts on the grab bar or the panel's edge, not on the
  body: Base UI keeps text in the body selectable. Touch drags work anywhere.
  Add `data-base-ui-swipe-ignore` to an element (a carousel) that must never
  start a swipe.
- A drawer with no `DrawerTitle` has no accessible name. Keep one, with
  `className="sr-only"` if it should not show.
- `snapPoints` apply to `down` and `up` sheets; `left`/`right` ignore them.
  A number up to `1` is a fraction of the viewport height, a larger number or
  `"px"`/`"rem"` string an absolute height. The panel shifts towards its own
  edge by Base UI's signed `--drawer-snap-point-offset` (positive on `down`,
  negative on `up`), so `snapPoints={[0.5, 1]}` shows half the panel on either.
  The grab bar shows on `down` sheets only, so on an `up` sheet a mouse drag
  starts on the panel's edge (see the first gotcha); touch works anywhere.
- `DrawerGrabber` is the visual grab bar. It is not Base UI's
  `Drawer.Handle`/`Drawer.createHandle`, which connect a trigger rendered
  outside `Drawer`; import those from `@base-ui/react/drawer`.

### The same items through shadcn's own CLI: the `@anbase` registry

`@anbase/cli` also ships every item above as a shadcn-format registry, in its
`registry/` directory: `registry.json` (the catalog) and one `<name>.json`
per item. Use it when an agent already works through the shadcn CLI; use
`anbase component add` when the project declares its own range for an item's
package (see Gotchas).

| Kind | `categories` | What `shadcn add` does | Example |
|---|---|---|---|
| Copy-source (every `anbase component add` item) | `copy-source` | Writes the same files `anbase component add` writes, through your `components.json` aliases (`@ui/combobox.tsx`, `@components/auth/sign-in-form.tsx`), installs the item's packages at the same pinned ranges, and prints the anbase modules it needs | `drawer`, `combobox`, `sign-in-form` |
| Package (one per `@anbase/components` export group) | `package` | Nothing: no files, no packages. `view` shows what the group exports and the import line; the package comes from `anbase add ui` | `button`, `sidebar`, `app-shell` |

Each item's `meta` names `anbaseModules` (apply them first: `ui` always,
plus `auth`/`forms` for the auth screens) and, for copy-source items, the
equivalent `anbaseCommand` and `anbaseRequires` (the items whose files it
imports).

The paths below assume `@anbase/cli` is a root devDependency, which is how
a project runs the CLI anyway; add it once if it is not:

```sh
bun add -d --exact @anbase/cli@<version>   # at the repo root
cd apps/client                             # where components.json lives
bunx shadcn@4.21.1 add ../../node_modules/@anbase/cli/registry/drawer.json --dry-run
bunx shadcn@4.21.1 add ../../node_modules/@anbase/cli/registry/drawer.json --yes
# Created src/components/ui/drawer.tsx, installed @base-ui/react@^1.9.0
```

Each path is the item file relative to the directory you run shadcn in. No
token is needed. An item that
imports another item's files (`combobox` imports `command`,
`otp-verify-form` imports `input-otp`) goes in the same call as that item:

```sh
bunx shadcn@4.21.1 add ../../node_modules/@anbase/cli/registry/command.json \
  ../../node_modules/@anbase/cli/registry/combobox.json --yes
```

A file that imports another target directory's file (`otp-verify-form` in
`components/auth` importing `input-otp` in `components/ui`) uses the
`@/components/ui/...` form, which shadcn rewrites to your `components.json`
`ui` alias, so it resolves whatever your aliases are.

**The `anbase-docs` MCP server lists them.** `list_registry_items`
(`category`, `query`, `limit` up to 200, default 50, `cursor` from the last
page's `nextCursor`, `projectDir`) returns the items of the registry your
installed `@anbase/cli` ships. Each carries `requires` and `add`: `{ command,
args, display }` for `bunx shadcn@4.21.1 add` with the files of the items it
imports first, then its own, as paths from `projectDir` (pass the directory
holding `components.json`); run `command` with `args`, or the quoted
`display` line in a shell. `get_registry_item` returns one item as shadcn
reads it, with the same `add`. A corrupt registry file is an error, never an
empty list.

**Writing your own copy: `anbase component registry`.** It writes the same
registry into the project, with the catalog and namespace you choose. With no
flags it writes exactly the files `@anbase/cli` ships.

| Flag | Type | Default | Effect |
|---|---|---|---|
| `--out` | path | `registry` | Directory it writes, relative to `--cwd` and inside it (symlinks followed). Files it no longer writes are left in place |
| `--force` | switch | off | Replace files in `--out` whose content differs; without it they block the run |
| `--namespace` | `@name` | `@anbase` | The `components.json` namespace the items point at once `--url` is set |
| `--name` | text | `anbase` | The catalog's `name` |
| `--homepage` | http(s) URL | `https://github.com/anbturki/anbase` | The catalog's `homepage` |
| `--url` | http(s) URL with `{name}` | unset | Where you serve the directory. Set, an item that imports another lists it as a namespaced `registryDependencies` (`@anbase/command`); unset, it lists none |
| `--dry-run` | switch | off | List the files, write nothing |
| `--cwd` | path | current directory | Project the paths are relative to |

```sh
anbase component registry --dry-run --json
anbase component registry --out registry --url "https://registry.example.com/r/{name}.json"
```

Under `--json` the envelope's `data` is `{ out, files, options: { namespace,
name, homepage, url }, componentsJson?, existing?, dryRun | applied }`;
`componentsJson` (with `--url`) is the entry to merge into `components.json`:
`{ "registries": { "@anbase": "<url>" } }`. Refusals, each writing nothing:

| Code | When |
|---|---|
| `INVALID_FLAG_VALUE` | A bad value, `param` naming the flag (`--url must contain {name}`); or a name after `registry` |
| `UNKNOWN_FLAG` | An `add` flag on `registry`, or the reverse |
| `FILE_CONFLICT` | A file in `--out` has other content and `--force` is not set; `existing` lists them (a re-run with the same options is no conflict) |
| `PATH_OUTSIDE_PROJECT` | `--out` resolves outside `--cwd`, including through a symlink |
| `WRITE_FAILED` | A file in `--out` cannot be read or written (permissions, a file where the directory should be) |

Gotchas:

- **`shadcn add` replaces a range you already declare.** A project on
  `sonner ^2.1.0` that adds `sonner.json` ends up on `^2.0.8`; shadcn has no
  flag to skip it. `anbase component add` keeps declared ranges and takes
  `--dependency`/`--no-install`, so prefer it for those items, or run
  `--dry-run` first and re-add your range after.
- **Adding `combobox.json` alone writes a file that does not compile.** It
  imports `./command`; add `command.json` in the same call (above).
- **`shadcn list`, `search` and the shadcn MCP server cannot see these items
  yet.** shadcn reads a `components.json` namespace only over HTTP(S), and
  the `@anbase` registry is not served from a URL yet; `view` and `add` take
  a file path, the catalog listing does not. Use `list_registry_items`
  instead.
- **Do not add an `@anbase` entry to `components.json` `registries` pointing
  anywhere but a host you control.** shadcn looks an unconfigured namespace up
  in its public directory, which is why the shipped items list no namespaced
  dependencies.

### Dependency versions

Modules install `@anbase/*` through `anbaseSpec()` from `src/versions.ts`, which
pins a caret range (`@anbase/db@^0.4.1`). A bare name would resolve to whatever
is latest at scaffold time and drag a generated project across a breaking
change without anyone choosing it; on a `0.x` version a caret stops at the next
minor, which is where those land.

A project keeps the range it was scaffolded with, so after a CLI update the
code a module generates can import something newer than the project
declares (`anbase add backend-workers` writes code using `@anbase/elysia`
0.13 APIs into a backend declaring `^0.12.1`, and `tsc` fails with `Module
'"@anbase/elysia"' has no exported member 'composeWorkerArounds'`). So
`add`, `upgrade --apply` and `doctor` compare each workspace's declared
`@anbase/*` ranges with the ones the modules' `bun add` calls use (the
render of the applied modules; for `add`, of the already-applied modules
in the target's `requires` closure, since the new ones install their own):

| Declared | Render installs | Result |
|---|---|---|
| `^0.12.1` | `^0.13.0` | bumped to `^0.13.0`: `bun add '@anbase/elysia@^0.13.0'` in that workspace |
| `0.12.1`, `~0.12.1`, `>=0.12.1` | `^0.13.0` | the operator is kept: `0.13.0`, `~0.13.0`, `>=0.13.0` |
| `^0.13.0` or higher | `^0.13.0` | nothing: a range is never lowered |
| `workspace:*`, `catalog:`, `latest`, a union, a URL | any | nothing: no plain minimum to compare |
| not declared | any | an install (`upgrade`), or the module's own `bun add` (`add`) |

Only `@anbase/*` packages are compared this way; a module's floor covers
any package by name (see "Security floors" below). Bun rewrites the entry in whichever
dependency group already lists it. Each bump is re-checked right before it
runs, so one a module's own `bun add` already raised further is skipped.
`add` and `upgrade` print the bumps in the plan (`Range bumps (N)`, one
`<workspace>: <package> <declared> -> <range> (<module>)` line each);
`--no-bump` skips every bump for that one run and prints them as a `warn`
instead; `anbase doctor` keeps reporting them (exit 1) until they are raised.

To keep one package below the minimum on purpose, pin it. The pin is
recorded in `.anbase/manifest.json` (`"pinned": ["@anbase/elysia"]`, next to
the answers, so every later `add`, `upgrade` and `doctor` honours it):

| Flag | On | Effect |
|---|---|---|
| `--pin <package>` (repeatable) | `add`, `upgrade` | adds the package to the manifest's pins; recorded when `add` applies or `upgrade --apply` writes |
| `--unpin <package>` (repeatable) | `add`, `upgrade` | removes it; the same run already bumps it |

A pinned package is never bumped, by a range bump or by a module's own
install: when a module `anbase add` (or an after-apply step of `anbase
upgrade --apply`) applies would `bun add` a pinned package that the
workspace already declares, that package is left out of the command and
the run logs `<package> is pinned; keeping <workspace>/package.json's range`
(a pinned package the workspace does not declare yet is still installed).
`add --pin` takes effect for the modules that same run applies. `add` and
`upgrade` list pinned packages under `warn N pinned range(s) below what
generated code imports, left as they are (--unpin <package> allows the
bump)`, and `anbase doctor` prints the same warning and still exits 0
(only unpinned ranges fail it). A pin never holds a range below a module's
floor (see "Security floors"). A name outside `@anbase/*` exits 2 before
anything is written: `--pin takes a @anbase/* package name (e.g. --pin
@anbase/elysia), not "zod".`

A hand-edited `"pinned"` entry that is not a valid npm package name makes
every command that reads the manifest exit 1 (``Manifest at
.anbase/manifest.json is malformed: `pinned` must be a list of package
names``); a valid name outside `@anbase/*` is accepted but has no effect.

```sh
anbase upgrade --pin @anbase/elysia --apply    # records the pin, bumps everything else
anbase upgrade --unpin @anbase/elysia --apply  # drops it and raises the range
```

`src/versions.ts` is generated, never hand-edited: `bun run version:packages`
(anbase's Changesets flow) regenerates it after bumping packages. `bun run check:versions` (part of `ci:gate`)
fails when it is stale, and a unit test fails when any module passes a bare
`@anbase/*` string to `bunAdd`.

Every `@anbase/*`-consuming module `requires: ["anbase"]`, so the `registry` answer and the
agent files are in place first.

#### Security floors

A module can require a minimum version of any package, third-party
included, whatever range it installs: `better-auth` at 1.7.7 or later
(GHSA-965c-763c-88jm) for the `auth` module. Without it a project keeps the
vulnerable range it declares forever, since a module never reinstalls a
package the project already declares. A floor is enforced, not advised:

| Command | With a workspace declaring the package below the floor |
|---|---|
| `anbase doctor` | `RANGE_BELOW_FLOOR` finding, severity `error`, exit 1; `belowMinimum` entry with `reason`; `fix` is `anbase upgrade --apply` |
| `anbase upgrade` (dry run, either ownership mode) | lists it under `Floor bumps (N), run as bun add:` with the reason on the next line; `data.bumps[].reason` |
| `anbase upgrade --apply` | runs the `bun add` in that workspace, re-reads the installing groups, and fails with `FLOOR_UNMET` (exit 1) if one is still below, with `data.unmetFloors` (below). A create-once project then records nothing; a managed one has already written its files and manifest, and the message says to re-run. A managed run that also failed to delete a file it no longer generates lists those in `data.undeletedFiles`, under the same `FLOOR_UNMET` code |
| `anbase upgrade --apply --no-bump` | leaves the range and prints `warn N range(s) below a floor a module sets, left as they are (--no-bump)`. A create-once project also keeps each module whose floor stays unmet at its recorded version (`data.heldBack`), so its changes stay listed; a managed project records its module versions as usual, since its files were merged from the new templates (the floor is checked again on every later run either way) |
| `anbase add <module>` | raises a declared range below the floor of any module in the closure, the new one included, then fails with `FLOOR_UNMET` (and `data.unmetFloors`) if one is still below |

`FLOOR_UNMET` as data, one entry per range still below:

```json
{"v":1,"ok":false,"command":"upgrade","error":{"code":"FLOOR_UNMET","message":"These ranges are still below a module's floor: apps/backend: better-auth ^1.7.6 is below ^1.7.7, the floor auth sets (security: ...)","hint":"A module's security floor is unmet. For each entry in data.unmetFloors, run bun add '<package>@<raiseTo>' in its workspace, then re-run anbase upgrade --apply."},"data":{"unmetFloors":[{"workspace":"apps/backend","package":"better-auth","declared":"^1.7.6","raiseTo":"^1.7.7","modules":["auth"],"reason":"security: ..."}]}}
```

```text
$ anbase upgrade
Floor bumps (1), run as bun add:
  apps/backend: better-auth ^1.7.6 -> ^1.7.7 (auth)
    security: better-auth 1.7.7 stops OAuth state from signing in as another user through the magic link (GHSA-965c-763c-88jm, critical)
$ anbase doctor --json --fields findings
{"v":1,"ok":false,"command":"doctor","error":{"code":"CHECK_FAILED",...},"data":{"findings":[{"severity":"error","code":"RANGE_BELOW_FLOOR","message":"apps/backend: better-auth ^1.7.6 is below ^1.7.7, the floor auth sets: security: ...","fix":"anbase upgrade --apply"}]}}
```

- Only workspaces that already declare the package are raised (every
  workspace the root `workspaces` lists, plus the root); a floor never
  installs a package. The declared operator is kept (`1.7.6` becomes
  `1.7.7`, `~1.7.6` becomes `~1.7.7`).
- A floor reads the groups that install the package: `dependencies`,
  `devDependencies` and `optionalDependencies`. `peerDependencies` states
  which versions a package works with, so it is never read or rewritten: a
  workspace with `dependencies` at `^1.7.6` and a peer at `^1.5.0 || ^2.0.0`
  gets `dependencies` raised and the peer left as it is.
- A package declared in more than one installing group is not raised by
  anbase: `bun add` rewrites one group only, whatever its flag, and can
  lower the other (with `dependencies` at `^7.0.0` and `devDependencies` at
  `^6.0.0`, `bun add pkg@^7.0.0 -d` leaves both at `^6.0.0`, checked on bun
  1.4.2). The plan lists it with `byHand` (`data.bumps[].byHand`, the
  groups), `--apply` fails with `FLOOR_UNMET` and `data.unmetFloors[].byHand`,
  and `doctor`'s finding names the groups. Set each group to the floor in
  that `package.json`, then `bun install`.
- A pin (`--pin`) never holds a range below a floor: the floor's bump runs
  whatever the project pinned, and `--pin` takes `@anbase/*` names only. The
  one way past a floor is `--no-bump`, for that run only, reported every time.
- Floors need no render: when a module's render fails, the import bumps are
  skipped with a warning, and every floor is still checked and enforced.
- A range with no plain lowest version (`catalog:`, a union, `1.7.x`, `^1.7`,
  `>=1.7.0 <2`, an `npm:` alias, `workspace:*`) cannot be compared, so it is
  never passed in silence: `doctor` reports a `FLOOR_UNCHECKED` finding
  (warn), and `upgrade` and `add` list a `FLOOR_UNCHECKED` warning
  (`data.warnings`). Declare a plain range at or above the floor, or confirm
  the installed version with `bun why <package>`.
- A workspace `package.json` that does not parse is reported as a
  `FLOOR_UNCHECKED` warning naming it (a `doctor` finding), never a crash;
  the other workspaces are still checked.
- When the root `workspaces` cannot be listed, every command checks the root
  and every `package.json` one or two directories down (outside
  `node_modules` and dot directories), and says so with a
  `FLOOR_WORKSPACES_UNLISTED` warning (a `doctor` finding).
- The check reads the declared range, not the lockfile: `^1.7.6` fails it
  even when the lockfile resolves 1.7.9. Raising it costs nothing and keeps
  a later install from going back below.

Floors the built-in modules set:

| Module | Packages | Minimum | Why |
|---|---|---|---|
| `auth` | `better-auth`, `@better-auth/api-key`, `@better-auth/mcp`, `@better-auth/oauth-provider`, `@better-auth/cimd`, `@better-auth/passkey` | 1.7.7 | GHSA-965c-763c-88jm (critical); the plugins release in lockstep with better-auth, so they move together |

A third-party module declares its own with `floors` (see `anbase-scaffold`):

```js
export default {
  id: "extra",
  // ...
  floors: [
    { name: "some-lib", minimum: "2.4.1", reason: "security: CVE-2026-0001 in some-lib below 2.4.1" },
  ],
};
```

A floor with a name that is not a package name, a `minimum` that is not a
version such as `1.2.0` (a range is refused), or an empty `reason` fails the
command with `MODULE_INVALID`.

#### Third-party packages a module installs

Modules install third-party packages at the range anbase's dependency trust
check evaluated, never unversioned (which took whatever was latest that
day). `anbase add <module> --dry-run --json` lists the exact specs in
`data.installs[].specs`.

| Package | Range | Installed by |
|---|---|---|
| `typescript` | `^6.0.3` | `base` (root, dev) |
| `@types/bun` | `^1.4.2` | `base` (root, dev) |
| `@types/node` | `^26.6.2` | `base` (root, dev) |
| `@biomejs/biome` | `2.5.14` | `biome` (root, dev) |
| `turbo` | `^2.11.3` | `turborepo` (root, dev) |
| `zod` | `^4.6.5` | `shared`, `forms`, `cache`, `storage`, `email`, `posthog`, `audit`, `auth`, `mcp`, `openapi` |
| `@elysia/openapi` | `^1.4.16` | `openapi` |
| `drizzle-orm` | `^0.45.3` | `db`, `rate-limit` (`apps/backend`, with `storage=database`) |
| `postgres` | `3.4.9` | `db` |
| `drizzle-kit` | `0.31.11` | `db` (dev) |
| `elysia` | `^1.4.30` | `backend` |
| `lucide-react`, `radix-ui` | `^1.48.0`, `^1.6.7` | `ui` |
| `@tanstack/react-query` | `^5.103.2` | `query` |
| `next-themes` | `0.4.6` | `theme` |
| `next-intl` | `^4.14.9` | `i18n` |
| `@elysiajs/eden` | `^1.4.9` | `eden` |
| `posthog-js`, `posthog-node` | `^1.438.7`, `^5.53.0` | `posthog` |
| `stripe`, `@stripe/stripe-js` | `^23.0.0`, `^10.0.0` | `stripe` |
| `@polar-sh/sdk` | `^1.0.2` | `polar` |
| `@opennextjs/cloudflare` | `^1.20.10` | `cloudflare-workers` |
| `wrangler` | `^4.149.0` | `cloudflare-workers`, `backend-workers` (dev) |

- A package the workspace already declares, in any dependency field, is
  left as it is: `anbase add posthog` in a backend that declares `zod
  ^4.9.0` keeps `^4.9.0`, including on `anbase add <id> --force`, which
  re-runs `apply` against the real project.
- Existing projects change nothing: `anbase upgrade` installs only
  packages a workspace lacks. A project that wants another range (a newer
  major such as TypeScript 7) passes `--dependency` (below), or raises it
  with `bun add` in that workspace; later `anbase add`/`anbase upgrade`
  runs keep it.
- The better-auth packages (`auth`) and `@cloudflare/containers`
  (`backend-workers` containers) install at the ranges their own sections
  describe, and `--dependency` cannot name them: they move in lockstep.

#### Choosing a package's range: `--dependency`

Use `--dependency <name>@<range>` on `init` or `add` when the project wants
a package from the table above at a range other than anbase's, at creation
time, in one call: a newer major before anbase moves to it, or an older one
the project must stay on. Without it, take anbase's range and `bun add` the
one you want afterwards.

```sh
anbase init app --preset api --dependency typescript@^7.0.0 --yes
anbase add turborepo --dependency turbo@^2.12.0 --dry-run --json   # data.installs[].specs: ["turbo@^2.12.0"]
anbase add base --force --dependency typescript@^7.0.0 --yes       # an existing project: re-apply the module that installs it
```

| Rule | Detail |
|---|---|
| Repeatable | once per package |
| Value | `<name>@<range>`: an exact version, or one `^`, `~`, `>=` or `=` range of a full version (`turbo@^2.12.0`, `typescript@7.0.1`). A tag (`latest`), a union of ranges or a URL is refused |
| Names | only a package from the table above that a module this run applies installs: the preset's modules for `init`; the new modules, plus the target with `--force`, for `add` |
| Effect | every `bun add` of that package in this run uses your range, in each workspace the modules install it to, also where the workspace already declares the package (otherwise a declared range is never moved) |
| Recorded | nothing: the flag holds for this run only. `anbase upgrade` keeps whatever range `package.json` declares |
| MCP | `dependencies` (a list of `<name>@<range>`) on `plan_init`, `init_project`, `plan_add` and `add_module` |

A refused value exits 2 with `INVALID_FLAG_VALUE` (`param`
`--dependency`) before anything is written, and the hint lists the packages
the run installs:

```text
error --dependency zod@^4.6.5 names no package these modules install, names one twice, or has no semver range.
  Pass --dependency <name>@<range> once per package these modules install (turbo), with an exact version or a ^, ~, >= or = range. --force re-applies a module the project already has.
```

Gotchas:

- The range is yours to vouch for: anbase checks its shape, not that the
  version exists or works with the generated code. A wrong one fails in
  the `bun add` step, after the files are written; `--dry-run` shows the
  exact specs first.
- On `add`, a module the project already has installs nothing unless it is
  re-applied with `--force`; naming its package without `--force` is
  refused.
- `@biomejs/biome` is not in the table above: its generated `biome.json`
  hardcodes the installed version's `$schema` and rules shape, which a
  version override would leave mismatched. Change it by hand after
  scaffolding: `bun add -d --exact @biomejs/biome@<version>`, then
  `bunx biome migrate --write`.
- An override on a package the project already pins, or one a module only
  installs under certain answers, is accepted but can install nothing: a
  pinned name is never re-bumped, and a conditionally-installed one simply
  never runs the `bun add` your range named. `--dry-run` shows the exact
  specs a run will actually install, before applying for real.

### Generated paths

The api mount (`API_MOUNT`, `WEBHOOKS_MOUNT`) and the shared package's name
(`sharedPackage(scope)`, `sharedConfigSpecifier(scope)`) come from
`src/modules/paths.ts`; `tests/ports.test.ts` fails when any other module
file spells `/api` or `}/shared` in generated code. Module versions: `auth`
0.27.1, `backend` 0.6.0, `backend-workers` 0.6.2, `client` 0.5.0,
`cloudflare-workers` 0.7.2, `db` 0.10.2, `email` 0.4.0, `shared` 0.3.0, `storage` 0.4.1,
`turborepo` 0.4.0, `audit` 0.5.0, `terraform` 0.3.1, `github-actions` 0.3.0,
`posthog` 0.2.0, `rate-limit` 0.1.0, `mcp` 0.1.0, `anbase` 0.3.0, `openapi` 0.1.0,
`dev-mcp` 0.1.0, `base` 0.4.0, `biome` 0.4.0.

## Third-party modules

A third-party module is a package that default-exports a `Module` (see
`anbase-scaffold`). Its code runs only when the project registers it in
`anbase.config.ts` at the project root; the `anbase-module` keyword in its
`package.json` only makes `anbase list` and `anbase add` show it.

| Source | Loaded when | Wins on id collision |
|---|---|---|
| Built-in modules | always | yes |
| `anbase.config.ts` `modules` entries: a package name (string) or an inline `Module` value | every command run with a project (`add`, `remove`, `upgrade`, `doctor`, `list --cwd`) | over nothing; a built-in id wins and a warning is printed |
| Installed package with `"keywords": ["anbase-module"]`, not registered | never; listed by `list --cwd`, named by `add` when an id is unknown, and by `upgrade`/`doctor` when an applied module has no definition | - |

Register and apply one:

```sh
bun add -d @acme/anbase-extra      # the root package.json must declare it
anbase add @acme/anbase-extra      # package name, not module id
```

`add` with a package name, before importing anything:

1. Refuses a package the root `package.json` does not declare in
   `dependencies`, `devDependencies` or `optionalDependencies` (a hoisted
   transitive install): `error: "<pkg>" is installed but not declared in
   <cwd>/package.json`, with the `bun add -d <pkg>` to run if you mean it.
2. Prints the package, its version, the field declaring it and any
   `preinstall`/`install`/`postinstall` scripts it declares, then asks
   `Trust <pkg> and register it in anbase.config.ts?`, default No. No exits
   1 with nothing imported or written. `--yes` accepts, as for every other
   prompt, and still prints the review.
3. Imports it, refuses a module id already taken, and writes the
   registration. With no `anbase.config.ts` it creates:

   ```ts
   export default {
     modules: ["@acme/anbase-extra"],
   };
   ```

   An existing file gets the name prepended to its one `modules: [` array,
   and the file is imported again to check the entry took. If there is no
   such array, more than one, or the edit landed somewhere that does not
   register (a comment, a string), the file is left exactly as it was,
   nothing is applied, and `add` prints the entry to add by hand
   (`modules: ["@acme/anbase-extra", ...]`); re-run `add` after.
4. Shows the usual plan and `Apply?`. Declining here keeps the registration
   (you already trusted the package); delete the entry to undo it.

A package already listed in `anbase.config.ts` is applied by package name or
module id without the review. Removing its entry stops anbase loading it;
`anbase remove <id>` needs it registered, because the definition supplies
`revert()`.

**Adopting in a project that relied on the keyword alone** (earlier CLIs
imported every installed keyword package on every command): `upgrade` and `doctor` now
print `warn Applied but not loaded, so left out: <id>.` followed by the
installed candidates. Run `anbase add <package>` once per module you still
use; the manifest already records it, so the result is `noop` plus the
registration.

A keyword module is a plain package:

```json
{
  "name": "@acme/anbase-extra",
  "type": "module",
  "main": "./index.js",
  "keywords": ["anbase-module"]
}
```

```js
export default {
  id: "extra",
  name: "extra",
  description: "x",
  category: "devops",
  version: "0.0.1",
  apply: async (ctx) => {
    await ctx.write("extra.txt", "hi\n");
  },
};
```

A registered module whose generated code reads environment variables
declares them with `taskEnv`, and the `turborepo` module writes them into
`turbo.json` like a built-in module's (see "Turborepo task env"): it is
rebuilt from every loaded module, so registering the package is enough, in
either order with `turborepo`. A malformed entry fails naming the module:
`extra: taskEnv declared {...}; each entry needs a variable name ...`.

```js
export default {
  id: "extra",
  // ...
  taskEnv: (answers) => [
    { name: "EXTRA_API_KEY", tasks: ["test"], credential: true },
    { name: "EXTRA_REGION", tasks: ["build", "test"], credential: false },
  ],
};
```

A registered module reports a step the project must take with `ctx.warn`,
so `anbase add --json` and `anbase upgrade --json` list it in
`data.warnings` (human output prints `message` on stderr, as
`ctx.log.warn` does):

```js
export default {
  id: "extra",
  // ...
  apply: async (ctx) => {
    ctx.warn({
      code: "EXTRA_ROUTES_UNMOUNTED",
      message: "extra: mount extraRoutes in routes/index.ts by hand.",
      hint: "Add .use(extraRoutes) to the routes barrel.",
    });
  },
};
```

A registered module whose `apply` or sibling hooks can throw on answers
(its own, or those of a module it `observes`) declares `checkRender`, so
`anbase add` and `anbase remove` refuse before any module writes instead
of failing after its siblings wrote their files. The command runs it once
per step (each module it applies, in order, or the module it removes), for
the module that step applies and for every applied module whose
`observes` names it. It is called with `{ before, after, applying }`:
`before` and `after` are read-only `ProjectView`s (see `anbase-scaffold`:
`read`, `exists`, `resolve`, `laidOut`, `fileOptions`, no write or exec)
whose `manifest` is a copy of the project before and after that step, and
`applying` is true when the step applies the module itself rather than only
running its sibling hooks. Render what the hooks would render from
`after.manifest` and throw (or return a rejected promise: an async check is
awaited); the error becomes the command's error, prefixed with the module
id unless it is already an answer error.

Only the manifests change from step to step: `before` and `after` read
files as they are before the command runs, since no step has written yet.
A second step's `after.read` does not see what the first step's module
would write, so decide from answers (`after.manifest`), never from a file
an earlier step creates. Your module's recorded answers, and those of the
modules it `observes`, are checked against their `answerSpecs` before any
`checkRender` runs, so a check need not repeat that validation.

```js
export default {
  id: "extra",
  observes: ["backend-workers"],
  // ...
  checkRender: ({ after }) => {
    const workers = after.manifest.modules["backend-workers"]?.answers;
    const environments = String(workers?.environments ?? "").split(",");
    if (workers && !environments.includes("prd")) {
      throw new Error("extra.target needs a prd environment in backend-workers.environments");
    }
  },
};
```

## Common mistakes

| Mistake | Why it's wrong | Fix |
|---|---|---|
| `bunx @anbase/cli` without a version in CI or an existing project | It runs whatever release is newest, so two runs can render different module versions | Pin `@anbase/cli` as a root devDependency, `bun install`, then `bunx anbase` / `bun run anbase` |
| Installing an `anbase-module` package and expecting `add <module-id>` to find it | The keyword only lists it; nothing is imported until the project registers it | `anbase add <package>` (by package name), or add it to `anbase.config.ts` |
| Wiring a consumer project's `AGENTS.md`/`CLAUDE.md` block by hand | The `anbase` module does exactly this, idempotently, with a revert | `anbase add anbase` (or `anbase init` with the `api` preset) |
| Expecting `anbase init` to see project-local modules | init has no project context yet - the target dir is empty | Third-party modules apply via `anbase add` after init |
| `anbase reattach` refuses with `does not hold every change` | The release does not contain the local edits (review changed or dropped them) | Read the printed diff; upstream what is missing, or `--force` to drop it |
| Re-running `add` to "refresh" a module and seeing `noop` | `add` never re-renders an applied module, whatever version the manifest records | `anbase upgrade <id> --apply` to update it; `--force` to re-apply the target |
| `tsc` fails right after `add`/`upgrade` with `has no exported member` from an `@anbase/*` package | The workspace declares a range below what the generated code imports; with `--no-bump` it stays that way | Run without `--no-bump` (and `--unpin` the package if it is pinned), or `anbase doctor` for the exact `bun add '<package>@<range>'` per workspace |
| `anbase upgrade --no-bump` every time to keep one package back, and `anbase doctor` failing on it | `--no-bump` is a one-run switch for every package, nothing is recorded | `--pin <package>` once; doctor then warns and exits 0 |
| `anbase upgrade <module> --no-wiring --apply` and another module's file (`turbo.json`) still holds the old value | `--no-wiring` plans the named module's own files only | Drop `--no-wiring`, or run a full `anbase upgrade --apply` |
| Using `add --force` to pull a template fix into an existing file | Module writes are only-if-absent, so an existing file is never rewritten | `anbase upgrade` (dry run), then `anbase upgrade --apply` |
| A patched `tsconfig.json` with comments always shows as a text conflict in `anbase upgrade` | By name it is strict JSON, which does not parse with comments, so it is compared as text | `upgrade: { files: { "tsconfig.json": { format: "jsonc" } } }` in `anbase.config.ts` (see "Per-file format and layout") |
| Running `build:worker:dev` and `build:worker:prd` of the client in one job and deploying the first bundle | Both write OpenNext's `.open-next`, so the second overwrites the first (the backend's go to `<buildOutdir>/<env>`) | Consume each client build before running the next one |
| Gitignoring `.anbase/base` in a managed project | It is the merge ancestor; without it every file reads as `drift` | Commit it with the manifest, or convert with `anbase ownership create-once` |
| Expecting `anbase upgrade` to fix a generated file in a create-once project | The project owns its files; upgrade only records versions, raises ranges and lists changes | Make the listed change by hand; package fixes arrive with the range bumps |
| `anbase add --dry-run` listing no `package.json` change | `bun add` edits it, and a dry run runs no command | Read the `Installs` lines |
| Re-running `upgrade --apply` after a patched-file conflict and expecting partial writes | A blocked patched file stops the whole apply, so nothing was written | `--take <path>[:<key>]` for anbase's side, `--keep <path>[:<key>]` for yours |
| Hand-editing an owned file such as `apps/backend/src/routes/index.ts` to add your first route | Every `upgrade` then merges your code with template changes (`merged`/`conflict` noise), and a project that forbids editing generated files cannot mount anything | Put it in the seeded sibling (`routes/app.ts`, `config/app.ts`, `db/src/app.ts`, `db/src/schemas/app.ts`), which the owned barrel already imports |
| `--keep` on a first-upgrade conflict, expecting it to stick | With no ancestor the kept value is stored as anbase's, so the next upgrade offers the new value again | `--keep <path>:<key>` on that next upgrade, or `--take` if you wanted anbase's value |
| Removing a module another one requires | Leaves dependents broken, so the CLI refuses | Remove the dependents first (the error lists them) |
| Re-running `anbase add <id>` after it failed with `Module "<observer>" failed in onSiblingApplied for sibling "<id>"` | `<id>` is already applied and recorded, so the re-run is a `noop`; only the observer's wiring (e.g. `turborepo`'s `turbo.json`) is missing | Fix the cause the message names, then `anbase add <observer> --force`. A failure in `onSiblingReverted` during `anbase remove` leaves the manifest unchanged: fix the cause and re-run `anbase remove <id>` |
| Adding `db:push` to the generated db scripts | Bypasses the migration ledger - the module omits it deliberately | Schema edits flow through `db:generate` + `db:migrate` |
| Hard-coding a single `@source` depth for an `@anbase/*` package, or detecting the depth once at apply time | Bun's `--linker isolated` (default for a fresh workspace) puts the package under `apps/client/node_modules`, `--linker hoisted` (npm/yarn-style) puts it at the workspace root - and a later install (a different Docker stage, CI, a linker override) can use a different layout than whichever was active when the module ran, silently going stale. A `@source` that matches nothing is Tailwind's own no-op with no warning, so a wrong single guess renders every component unstyled with no error | `addTailwindSource` in `src/modules/tailwind-source.ts` emits both candidate `@source` lines unconditionally (a no-op line costs nothing) and warns (`warnIfSourceUnresolved`) if neither candidate `dist/` actually exists on disk after the install |
| Adding a module that writes a `loadEnv(...)` composition root without installing `@anbase/env` into that workspace | `shared` having it does not put it in `apps/backend`'s resolution - the generated file fails `tsc` with TS2307, and only in the generated project, not in the module's own tests | Every module writing one installs `anbaseSpec("@anbase/env")` alongside its own package |
| Contributing a compose service from a module's `apply()` | It conjures a `compose.yaml` holding only that service on a project that never took the compose module | Contribute from `onSiblingApplied` only, as `db` and `cache` do |
| Having `onSiblingApplied` rewrite a user-customizable file (one guarded by `writeUnlessCustomised`) when the sibling shows up later | `writeUnlessCustomised` treats any content diff from what it last wrote as "the user customized it" and skips the rewrite - the sibling hook's write silently no-ops instead of wiring anything, and nothing reports the failure | Route the varying part through a small, wholly-owned sibling file the hook can unconditionally `ctx.write(..., {overwrite: true})` instead (`auth`'s `auth-email.ts`, referenced unconditionally by the customizable `auth.ts`) - never branch the customizable file's own template on sibling presence |
| Sharing one Postgres client across requests on the backend Worker | A Worker cannot reuse a connection across requests; the next request hangs or fails on a stale one | Apply `db` with `backend-workers`, which generates `runWithDatabase` in the `around` chain - one client per request |
| Hand-adding an `r2_buckets` entry without `bucket_name` to `wrangler.jsonc` | wrangler 4 provisions a missing bucket on deploy by default - live infrastructure nobody chose | The deploy scripts turn provisioning off; name existing buckets through `storage.r2Buckets` |
| Dropping an environment with `anbase add <module> --force --answer <module>.environments=...` while another recorded answer still names it (`observability=true,dev:false`, `observabilitySampling=dev:0.1`, `services=dev:AUTH=...`) | The re-apply keeps the other recorded answers, which now name an environment the module no longer generates, so it fails: `<module>: observability names dev, which is not one of <module>.environments (prd). Change both in one run: anbase add <module> --force --answer <module>.environments=<...> --answer <module>.observability=<without dev>.` | Pass every per-environment answer that names the dropped environment again in the same command, without it. For `db`/`storage` answers, change them together with `anbase upgrade --answer backend-workers.environments=... --answer db.hyperdriveIds=... --apply` |
| Running the bare `deploy`/`upload` once `environments` is set | It exits 1 with `deploy targets one wrangler environment, run deploy:<env>`; deploying the top-level Worker would create a second Worker nothing manages | `bun run deploy:<env>` |
| No `observability` key in a Worker's `wrangler.jsonc` | `wrangler deploy` sends `enabled: false` and turns Workers Logs off on the live Worker | anbase always writes the key: `true` for a new project, `false` (what deploys already sent) for a client recorded before `cloudflare-workers` 0.5.0 until `--answer cloudflare-workers.observability=true` |
| A generated Next app failing `tsc --noEmit` on `LayoutProps` | Next emits route types into `.next/types`, so they don't exist on a fresh scaffold | The `client` module's `typecheck` runs `next typegen` first |
| Assuming a workspace-scoped sibling package is named after its directory (`apps/backend` -> `<scope>/backend`) | Only the directory is anbase's contract (`base` writes `apps/*`+`packages/*` globs) - the package name inside is the consumer's, and a retrofit onto an existing project brings its own | Read the sibling's real `package.json` `name` (`readPkg` from `@anbase/scaffold`) instead of composing it, the way `eden` does |
| Trusting a payments/webhook provider's own official Elysia/framework adapter package to be current | An adapter pins its own copy of the provider's SDK (`@polar-sh/elysia@0.5.6` pins `@polar-sh/sdk@^0.47.0`), which can predate a signing-scheme cutover the provider made on their own docs page - the adapter's README staying unchanged tells you nothing | Before porting a new payments provider, read that provider's *own current* webhook-signing docs (not the adapter's), and call the provider's stable top-level SDK directly if the adapter's pinned dependency range doesn't cover it |

## Don't hand-roll this

Never hand-write a generated project's registry wiring, backend plumbing, or
db layout when a module exists for it, and never copy a module's template
into a project to change it - use the module's answers and extension points,
and send what they do not cover back to anbase (`anbase-eject`,
`request-anbase-feature`) so every future scaffold gets the fix.
