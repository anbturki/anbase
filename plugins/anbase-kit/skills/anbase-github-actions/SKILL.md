---
name: anbase-github-actions
description: Use when a project needs its GitHub Actions workflows - CI on every pull request (lint, typecheck, test and build, with a Postgres service and migrations), a read-only Terraform plan per environment, a manual Terraform apply behind a GitHub environment with reviewers, or a deploy of its Cloudflare Workers per environment - with actions pinned to commit SHAs, no token permissions by default, and the GitHub environments, secrets and variables set from a command instead of the UI. Trigger phrases - "GitHub Actions", "CI workflow", "deploy workflow", "tf-plan", "tf-apply", "pin actions to SHA", "set up CI secrets", "anbase add github-actions". The `github-actions` module of @anbase/cli generates and maintains these workflows; they should be generated with `anbase add github-actions` and changed through `anbase upgrade`, never hand-written or hand-edited in a project.
---

# github-actions (an `anbase` CLI module)

`anbase add github-actions` writes the project's GitHub Actions workflows and
a `gh` script that sets up what they read. Which workflows exist follows the
other modules the project has, in either apply order:

| Workflow | Generated when | Does |
|---|---|---|
| `ci` | always | on every pull request: installs from the frozen lockfile, runs the root scripts (`lint` with `biome`; `typecheck`, `test`, `build` with `turborepo`), and with `db` migrates a Postgres service first, as the owner, then gives `db.appRole` its login |
| `tf-plan` | `terraform` with `r2` or `s3` state and `terraformBinary` `terraform` or `tofu` | `fmt -check`, then one job per Terraform environment running `init`, `validate` and `plan -lock=false` with that environment's read-only credentials, the plan in the job summary; with `terraformBinary=tofu` it installs OpenTofu instead |
| `tf-apply` | same | manual (`workflow_dispatch`, pick the environment): one job per environment that plans and applies (or, with `applyMode=saved`, applies the plan a tf-plan run saved), waiting on a GitHub environment (`terraform-<env>`) holding the write credentials and the reviewers; runs only from `applyBranch` |
| `deploy` | `backend-workers` or `cloudflare-workers` with deploy scripts | runs `ci`, then per environment: migrates the database from the environment's migration URL secret, and runs each Workers app's `deploy:<env>` script; runs only from `deployBranch`, and each environment waits for a repository variable (`DEPLOY_<ENV>_ENABLED`) to be `true` |

Plus `.github/bin/setup-ci`, which creates the GitHub environments and sets
every secret and variable the workflows read through `gh`.

See the `anbase` skill for how to install anbase and how to propose changes,
`anbase-cli` for `anbase add`/`upgrade` in general, and `anbase-terraform` for
the Terraform tree the plan and apply workflows run.

## When to use it, and when not

- Use it for a project on GitHub whose CI, Terraform plans and Workers
  deploys should run from Actions, reviewed and least-privilege, without
  re-deriving the same pins and service setup per project.
- Skip it for another CI provider (none is generated yet), or when the
  project already has hand-maintained workflows it does not want replaced:
  the module writes only files that do not exist or still read what it
  wrote, but the workflows would then live side by side.
- Out of scope: branch protection rules, publishing packages, preview
  deployments per pull request, and running anything against GitHub itself:
  the CLI only writes files; you run `setup-ci`.

## Adding it

```sh
anbase add github-actions
git add .github .anbase && git commit -m "Add CI workflows"
```

What an `api` project gets:

```text
.github/workflows/ci.yml   actionlint job + checks job (Postgres service, db:migrate, lint)
.github/bin/setup-ci       gh script: environments, secrets, variables
```

With `terraform` (remote state), `backend-workers` and `cloudflare-workers`
(`environments=dev,prd`) applied too, `tf-plan.yml`, `tf-apply.yml` and
`deploy.yml` join them.

Every action is pinned to the full commit SHA of its release, with the
version as a trailing comment, e.g.
`uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1`.
GitHub calls a full commit SHA "the only way to use an action as an
immutable release" (docs.github.com/en/actions/reference/security/secure-use):
a tag can be moved to other code. Each pinned release is the commit its tag
names in the action's own repository, never a fork, and each one is
reviewed (licence, maintenance, advisories) before a CLI release ships it; new pins reach a project with a newer `@anbase/cli` and `anbase
upgrade github-actions`. SHA pins change Dependabot's alerts, not its
updates: GitHub "will not create alerts for actions pinned to SHA values"
(same page), so a vulnerable pinned action raises no Dependabot alert; the
CLI releases above are how fixed pins arrive. A step you add by hand is
yours to pin the same way. Container images (`container:`, `services:`) are
not pinned by this module; pin them by digest yourself.
Each workflow starts with `permissions: {}` and each job gets
`contents: read` only; checkout never persists the token; nothing from an
event payload or an input is expanded inside a script.

## Setting up GitHub

The workflows need GitHub environments, secrets and variables. Someone with
admin rights on the repository sets them from a command, never the UI:

```sh
NEXT_PUBLIC_API_URL_DEV=https://api-dev.example.com \
NEXT_PUBLIC_API_URL_PRD=https://api.example.com \
  bash .github/bin/setup-ci
```

`setup-ci` needs `gh` logged in with admin rights on the repository
(`GH_REPO=<owner>/<repo>` picks another one), plus `jq` and `git`. It:

- checks `gh`, `jq` and `git` are installed, and says which plan features a
  private repository needs before it starts (see "GitHub plan limits");
- creates each deploy environment (`<env>`) and apply environment
  (`terraform-<env>`), each limited to `deployBranch` or `applyBranch`, with
  the reviewers the answers name; a wait timer, self-review rule or
  reviewers set earlier on GitHub stay unless the answers name reviewers;
- sets each secret and variable, reading its value from, in order: the
  environment variable `<NAME>_<ENVIRONMENT>` (for one GitHub environment,
  e.g. `NEXT_PUBLIC_API_URL_DEV`), the variable `<NAME>`, the Terraform keys
  dir file `.<keysPrefix><NAME>` that `bin/write-token-keys` wrote, and for
  each environment's migration URL the Terraform output
  `owner_database_url`;
- never prints a value, and exits 1 listing every required value it found
  no value for; an optional one (a Cloudflare resource token, `AWS_REGION`)
  with no value is listed in a `note:` line instead, since only some roots
  need it;
- stops with GitHub's answer the first time GitHub refuses an environment,
  secret or variable, instead of carrying on half set up;
- warns when `NEON_PLAN_API_KEY` holds the same key as `NEON_API_KEY`;
- re-runs safely: it updates what exists.

Deploys stay off until you turn each environment's gate on:

```sh
gh variable set DEPLOY_DEV_ENABLED --body true
```

What it sets, by default:

| Name | Kind | Where | Read by | Value from |
|---|---|---|---|---|
| `CLOUDFLARE_ACCOUNT_ID` (rename with `variableNames`; an `<env>:` rename is set in that environment instead) | variable | repository | tf-plan, tf-apply, deploy | keys dir |
| `R2_STATE_RO_ACCESS_KEY_ID`, `R2_STATE_RO_SECRET_ACCESS_KEY`, or `R2_STATE_<ENV>_RO_*` for a root with its own state bucket (`terraform.stateScope`) | secret | repository | tf-plan (r2 state) | keys dir |
| `TF_PLAN_PASSPHRASE` | secret | repository | tf-plan (encrypts the saved plan) and tf-apply (decrypts it), with `applyMode=saved` | the environment, or the keys dir file `.<keysPrefix>TF_PLAN_PASSPHRASE` |
| `AWS_PLAN_ACCESS_KEY_ID`, `AWS_PLAN_SECRET_ACCESS_KEY` | secrets | repository | tf-plan (s3 state) | the environment |
| `AWS_REGION` | variable | repository | tf-plan, tf-apply (s3 state without a `terraform.region` `state:` entry; with one, the backend block holds the region) | the environment |
| `NEON_PLAN_API_KEY` | secret | repository | tf-plan (Neon) | keys dir or the environment; a key of its own, not the apply key (see below) |
| `CLOUDFLARE_PLAN_API_TOKEN`, or `CLOUDFLARE_PLAN_<ENV>_API_TOKEN` per environment `terraform.tokens` lists as `plan:<env>` | secret, optional | repository | tf-plan (Cloudflare edge), none when `terraform.tokens` issues no plan token | keys dir |
| `R2_STATE_ACCESS_KEY_ID`, `R2_STATE_SECRET_ACCESS_KEY` (`R2_STATE_<ENV>_RW_*` for a root with its own state bucket; or `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`), `NEON_API_KEY`, `CLOUDFLARE_WORKERS_API_TOKEN`, `CLOUDFLARE_HYPERDRIVE_API_TOKEN`, `CLOUDFLARE_R2_API_TOKEN` (`CLOUDFLARE_<JOB>_<ENV>_API_TOKEN` for a `<job>:<env>` entry in `terraform.tokens`) | secret (the Cloudflare tokens optional) | each `terraform-<env>` | tf-apply | keys dir |
| `CLOUDFLARE_DEPLOY_API_TOKEN`, or `CLOUDFLARE_DEPLOY_<ENV>_API_TOKEN` for an environment `terraform.tokens` lists as `deploy:<env>` | secret | each deploy environment | deploy (as `CLOUDFLARE_API_TOKEN`); when `terraform.tokens` issues none, a warning names the secret to set by hand | keys dir |
| `TF_TOKEN_<HOST>` (periods as `_`, hyphens as `__`) or the `registryTokenSecrets` name | secret | repository, and each `terraform-<env>` | tf-plan, tf-apply, for a `terraform.providerSources` entry on a registry host other than the two public ones (`registry.terraform.io`, `registry.opentofu.org`, whichever CLI runs) | the environment |
| `DATABASE_MIGRATION_URL`, or `DATABASE_URL` when `db.appRole` is not set (whichever `db.migrationUrlEnv` resolves to) | secret | each deploy environment | deploy's migration | Terraform output `owner_database_url`, or the environment |
| `NEXT_PUBLIC_API_URL` | variable | each deploy environment | deploy's client step (with `cloudflare-workers`) | the environment |

Write credentials (read-write state keys, resource tokens, the apply Neon
key, the deploy token, migration URLs) are environment secrets, so only the
jobs that wait on those environments get them. The plan credentials are
repository secrets and are not write-protected the same way; see "Who can
read what" below. A resource token no root uses is simply not set:
`tf-apply` writes the tokens it finds, and `bin/tf` names any a root still
needs (`tf: missing: <file>`).

### What the Terraform workflows take from the terraform module

| `terraform` answer | What the workflows do |
|---|---|
| `dir`, `envsDir` | run `bin/tf` and `bin/ci-keys` under `dir`, with each root at `<dir>/<envsDir>/<env>`; `setup-ci` reads each root's `owner_database_url` there |
| `environments` | one plan job and one apply job per environment |
| `terraformBinary` | `terraform` installs Terraform (`hashicorp/setup-terraform`), `tofu` installs OpenTofu (`opentofu/setup-opentofu`); `fmt` runs with the same CLI. A path or any other command skips tf-plan and tf-apply with a warning, since a runner does not have it |
| `terraformVersion` | the installed version (`terraformVersion` or `tofuVersion` above) must meet it, or the render is refused: `github-actions: terraformVersion is 1.10.0, which terraform.terraformVersion (>= 1.11) does not allow; ...` |
| `keysPrefix` | the keys-dir variable (`<keysPrefix>KEYS_DIR`) and token-file variable the jobs set |
| `tokens` | which Cloudflare tokens exist: `plan:<env>`, `deploy:<env>` and a root's own `workers:<env>`, `hyperdrive:<env>`, `r2:<env>` give that environment its own secret; a list without `plan` writes no plan token, and one without `deploy` warns that the deploy secret must be set by hand |
| `stateScope` | a root with its own state bucket plans with `R2_STATE_<ENV>_RO_*` and applies with `R2_STATE_<ENV>_RW_*`, under the names `bin/tf` reads |
| `region` (`state:<region>`) | with S3 state and a state region, no `AWS_REGION` is read |
| `providerSources` | a source on a host other than the two public registries adds that host's `TF_TOKEN_<host>` to the plan and apply jobs |
| `stateBackend` | `local` skips tf-plan and tf-apply with a warning |
| `extraRoots` | each root the project keeps by hand gets a plan job and an apply job (`terraform-<name>`) like an environment's |
| `extraTokens` | each apply job can hand its root the project's own tokens (`CLOUDFLARE_<JOB>_API_TOKEN`, a root's `<job>:<env>` one first), optional like the resource tokens |

### Who can read what

- **Plan credentials reach any branch in the repository.** A pull request
  from a branch of the same repository gets repository secrets, and can
  change `bin/tf` or the workflow to print them. Treat
  `R2_STATE_RO_*`, `NEON_PLAN_API_KEY` and `CLOUDFLARE_PLAN_API_TOKEN` as
  readable by anyone with push access.
- **The read-only state keys read the whole state**, and the state holds
  every sensitive output, `owner_database_url` included. Whoever can read
  the plan keys can read the owner's database URL.
- **Neon has no read-only API key**: personal, organization and
  project-scoped keys can all change what they reach (a project-scoped key
  has Editor access to its one project; neon.com/docs/manage/api-keys). The
  smallest plan key is a project-scoped one, which reaches one project, so a
  plan over several environments needs an organization key. Never reuse the
  apply key; `setup-ci` warns when you do.
- **`TF_PLAN_PASSPHRASE` is a repository secret**, so any branch that can
  push a workflow can read it, the same exposure as the read-only state
  keys (which already read the whole state a plan holds). It cannot forge
  an apply: tf-apply takes only an artifact of a successful tf-plan run on
  `applyBranch` for the commit being applied.
- Fork pull requests get no secrets at all.

## Applying a saved plan

With `applyMode=saved`, what reviewers read in a tf-plan run is exactly what
tf-apply applies:

```sh
anbase upgrade github-actions --answer github-actions.applyMode=saved --apply
(umask 077; openssl rand -base64 32 > ~/.keys/.APP_TF_PLAN_PASSPHRASE)
bash .github/bin/setup-ci                      # sets TF_PLAN_PASSPHRASE on the repository
```

- **tf-plan**, on a push to `applyBranch` or a manual run there, saves each
  environment's plan when it has changes: it encrypts the plan file with
  `gpg --symmetric --cipher-algo AES256` under `TF_PLAN_PASSPHRASE` (a plan
  file holds the prior state in cleartext, sensitive values included) and
  uploads `tfplan-<env>` as an artifact kept `planRetentionDays` days (at
  most 90, unless the repository's settings allow more). Only `push` and
  `workflow_dispatch` runs save a plan; pull request runs save nothing.
- **tf-apply** takes the environment and `plan_run_id`, the tf-plan run's id
  (`gh run list --workflow tf-plan.yml --branch main`). Before anything
  else it checks, with `gh run view`, that the run is a successful tf-plan
  run on `applyBranch`, from a `push` or `workflow_dispatch` event, whose `plan <env>` job passed,
  on the commit being applied; then it downloads and decrypts that plan and
  runs `apply tfplan`. The job gets `actions: read` for that, and nothing
  else beyond `contents: read`.
- Terraform refuses a saved plan whose state changed since it was made
  (`Saved plan is stale`), so an apply never lands on top of another: run
  tf-plan again and apply the new run.

```sh
gh workflow run tf-apply.yml --ref main -f environment=prd -f plan_run_id=<run id>
```

- A plan with no changes saves nothing, so its run has no artifact and
  tf-apply fails at the download: there is nothing to apply.
- Each plan uses the read-only credentials; the apply supplies the write
  ones. The Cloudflare token variables are ephemeral, so Terraform keeps
  none of them in the plan and asks for them again at apply, which the
  apply job's keys give it.

## CI test values

turbo passes a task only the variables `turbo.json` declares, and ci's
values come from the job's environment, so a test that reads a variable
fails in ci unless the job sets it. ci sets the database's own, and:

- with `audit`, a fixed, public 32-byte base64 key under
  `audit.cursorKeyEnv` (default `AUDIT_CURSOR_KEY`), since `audit.ts`
  refuses to load without one;
- every `ciEnv` entry, which wins over a module's value, e.g. `--answer
  github-actions.ciEnv=PAGE_CURSOR_KEY:<base64 test key>,HOST_MINI_APPS:fixture`.

A variable the project declares for `test` or `build` through `turborepo.env`,
`passThroughEnv`, `globalEnv` or `globalPassThroughEnv` with no ci value is
reported on `anbase add`/`upgrade`: `github-actions: ciEnv gives
HOST_MINI_APPS no value, which turborepo passes to test or build; ci runs
them with it unset. ...` (wildcards and the variables a runner sets itself,
`CI`, `GITHUB_*`, `RUNNER_*`, are skipped). `ciEnv` cannot replace the
database variables ci sets. better-auth needs no secret in tests: it skips
its secret check under `NODE_ENV=test`, which `bun test` sets.

## Worker variables and secrets at deploy

`wrangler deploy` deletes every Worker variable its config does not hold
(`--keep-vars` off; wrangler 4 `deploy --help`), so variables set by hand or
by an earlier script are lost on the next deploy. `deployWorkerVars` and
`deployWorkerSecrets` set them on every deploy:

```sh
anbase upgrade github-actions \
  --answer 'github-actions.deployWorkerVars=backend:WEB_APP_URL=output:app_origin,backend:EMAIL_PROVIDER=value:cloudflare,BRAND' \
  --answer 'github-actions.deployWorkerSecrets=backend:BETTER_AUTH_SECRET,dev.backend:EMAIL_TOKEN=key:CLOUDFLARE_EMAIL_SEND_DEV_API_TOKEN' --apply
bash .github/bin/setup-ci
```

| Entry | The deploy reads | setup-ci sets it from |
|---|---|---|
| `NAME` | the GitHub variable `NAME` of the deploy environment | `NAME_<ENV>`, then `NAME` in its environment |
| `NAME=output:<output>` | the variable `NAME` | that Terraform output of the environment's root (`bin/tf output -raw`) |
| `NAME=var:<VARIABLE>` | the variable `VARIABLE` | `VARIABLE_<ENV>`, then `VARIABLE` |
| `NAME=key:<KEY>` | the variable `NAME` | the keys-dir file `.<keysPrefix><KEY>` |
| `NAME=value:<value>` | nothing: the value is written into the workflow | nothing |
| secret `NAME` (or `=output:`, `=key:`) | the deploy environment's secret `NAME` | as above |

Scopes work as for `deployVariables`: `backend:`, `client:`, `<env>:` or
`<env>.<target>:`. Each deploy step then runs, e.g.
`bun run deploy:dev --secrets-file "$secrets_file" --var "WEB_APP_URL:$WORKER_VAR_WEB_APP_URL"`:
the secrets go to a mode-600 JSON file in `$RUNNER_TEMP`, removed when the
step ends, which wrangler adds to the Worker's secrets (secrets it does not
name stay). An empty variable or secret fails the step naming it. The
client's `--var` and `--secrets-file` arguments are quoted once more, since
`opennextjs-cloudflare deploy` runs wrangler through a shell with its
arguments joined; a value keeps its spaces, quotes and trailing newlines.

- `=output:` needs a Terraform root for that deploy environment; one without
  is refused (`... but stg has no Terraform root to read it from; set it
  from the environment instead.`).
- A value set by `setup-ci` from an output is copied once: run `setup-ci`
  again after the output changes.

## Checking the recorded answers

`bin/sync-answers` records each root's Hyperdrive id and bucket name as
`db.hyperdriveIds` and `storage.r2Buckets`, which the Worker config binds.
With `driftCheck=true` each tf-plan job compares its root's outputs with
`.anbase/manifest.json` after the plan, and fails naming the stale answer
until `bin/sync-answers` has recorded them and the result is committed:

```text
::error file=.anbase/manifest.json::db.hyperdriveIds does not record dev:<id> from infra/terraform/envs/dev; run infra/terraform/bin/sync-answers and commit the result
```

An output not in the root's state yet (a root never applied) is a notice,
not a failure. `.anbase/manifest.json` joins tf-plan's path filters, and
`planPaths` adds any others the project's roots read (a `wrangler.jsonc` a
hand-written file decodes, `bun.lock`).

## A project that is a folder of its repository

GitHub runs only the workflows in `.github/workflows` at the repository's
root ("You must store workflow files in the `.github/workflows` directory of
your repository",
docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax),
and it does not follow a symlink there
(github.com/orgs/community/discussions/109744). When the anbase project is a
folder of a larger repository (`repo/app/.anbase/manifest.json`), the
workflows it writes in `app/.github/workflows` never run, and every step
would run from the wrong directory. `anbase add github-actions` warns:

```text
warn github-actions: this project is app inside its git repository, and GitHub runs only the repository root's .github/workflows, so these workflows never run; set --answer github-actions.projectPath=app, then run the sync-workflows script it writes.
```

Set `projectPath` to the project's directory from the repository root:

```sh
anbase add github-actions --force --yes --answer github-actions.projectPath=app   # create-once project
anbase upgrade github-actions --answer github-actions.projectPath=app --apply     # managed project
bash .github/bin/sync-workflows          # copies the workflows to <repo>/.github/workflows; commit both copies
```

What changes with `projectPath=app`:

| Generated piece | Becomes |
|---|---|
| every workflow | `defaults.run.working-directory: app`, so every `run` step runs from the project |
| a step's own `working-directory` (migrations, each Workers app's deploy) | `app/packages/db`, `app/apps/backend`: a step's directory is resolved from the repository root, not from the default (actions/runner `ScriptHandler.cs`) |
| `bun-version-file`, artifact paths, the local-registry check's annotation | start with `app/` |
| tf-plan's `paths` filters | `app/infra/terraform/**`, `app/.anbase/manifest.json` and each `planPaths` entry under `app/` (`!` kept first); the workflow files themselves stay `.github/workflows/<name>.yml`, where they run |
| `.github/bin/sync-workflows` (next to the setup script) | new: copies each generated workflow to `<repo>/.github/workflows`; `--check` copies nothing and exits 1 naming each one missing or different there |
| ci's checks job | gains `bash .github/bin/sync-workflows --check`, so a pull request fails while the root runs other workflows than the project generates |

The workflows are still generated in the project, so `anbase upgrade` keeps
merging template fixes into them; after an upgrade, run `sync-workflows`
again and commit both copies. `uses: ./.github/workflows/ci.yml` in deploy
names the root copy, which is the one GitHub runs.

- The repository root keeps one set of workflow files: give each project its
  own names with `workflowPrefix` (`app-ci.yml`) when two share a
  repository, or sync-workflows overwrites the other's.
- A workflow anbase stops generating is deleted from the project, but its
  root copy stays and keeps running: delete it from `<repo>/.github/workflows`
  by hand.
- `projectPath` that does not match where the project sits warns on every
  apply, naming the right value; outside a git repository nothing is checked.
- `setup-ci` stays in the project and runs from there as before.

## Answers

Every answer is recorded in `.anbase/manifest.json`. Empty text means
"derive it" where the table says so.

| Answer | Type | Default | Effect |
|---|---|---|---|
| `workflows` | comma list of `ci`, `tf-plan`, `tf-apply`, `deploy`, or empty | empty: `ci`, plus `tf-plan`/`tf-apply` with terraform on remote state, plus `deploy` with a Workers module that has deploy scripts | which workflows exist; naming one the modules cannot support is refused |
| `workflowPrefix` | lowercase file-name start, or empty | empty | every workflow's file and name is `<prefix><workflow>` |
| `workflowNames` | comma list of `<workflow>:<name>` | empty | a file and workflow name per workflow, e.g. `ci:checks,deploy:release` |
| `provider` | `github` | `github` | the CI provider the files are written for |
| `branches` | comma list of branch names | `main` | pushes to them run CI (the deploy branch runs it through deploy) |
| `deployBranch` | branch name or empty | the first of `branches` | the branch pushes deploy from; every deploy job and deploy environment accepts only it |
| `applyBranch` | branch name or empty | the first of `branches` | the only branch tf-apply runs from and apply environments accept; tf-plan runs on its pushes |
| `runner` | runner label | `ubuntu-24.04` | `runs-on` of every job |
| `jobRunners` | comma list of `<job>:<label>` or `deploy.<env>:<label>` | empty | `runs-on` per job over `runner` |
| `bunVersion` | `x.y.z` or empty | empty: `packageManager` in `package.json` (the Bun `base` pins) | the Bun CI installs |
| `terraformVersion` | `x.y.z` | the latest Terraform release when this CLI was built | the Terraform tf-plan and tf-apply install (with `terraform.terraformBinary=terraform`); refused unless it meets `terraform.terraformVersion` |
| `tofuVersion` | `x.y.z` | the latest OpenTofu release when this CLI was built | the OpenTofu they install with `terraform.terraformBinary=tofu`; refused unless it meets `terraform.terraformVersion` |
| `registryTokenSecrets` | comma list of `<registry host>:<secret name>` | empty: `TF_TOKEN_<HOST>` | the secret holding each private registry's token; a host no `terraform.providerSources` entry uses is refused |
| `actionlint` | boolean | `true` | a job that lints the workflows with actionlint, its linux archive for the runner's architecture (`X64`, `ARM64`) checked against its SHA-256; another OS or architecture fails naming it |
| `checks` | comma list of `lint`, `typecheck`, `test`, `build`, `none`, or empty | empty: `lint` with biome; `typecheck`, `test`, `build` with turborepo | the root scripts ci runs; `test` and `build` run after the migration; naming one no applied module adds is refused |
| `timeoutMinutes` | integer 1-360 | `20` | `timeout-minutes` of every job |
| `jobTimeouts` | comma list of `<job>:<minutes>` or `deploy.<env>:<minutes>`, jobs `actionlint`, `checks`, `fmt`, `plan`, `apply`, `deploy` | empty | a timeout per job over `timeoutMinutes` |
| `applyMode` | `replan` or `saved` | `replan` | `replan`: tf-apply plans and applies in one job after the apply environment is approved. `saved`: tf-plan saves an encrypted plan per environment on `applyBranch`, and tf-apply applies exactly that plan (see "Applying a saved plan"); needs both workflows |
| `planRetentionDays` | integer 1-90 | `3` | with `applyMode=saved`, how many days a saved plan stays downloadable |
| `postgresImage` | image reference or empty | empty: `postgres:17-alpine` (what compose runs), at `terraform.postgresVersion` when terraform is applied | the ci Postgres service |
| `deployEnvironments` | comma list | empty: every environment a Workers module lists, else `dev` | one deploy job each. Empty: each job releases only the Workers modules that list that environment, and a Workers module with no `environments` releases its top-level Worker from the first job, so modules with different environments never conflict. Set: every job releases every Workers module, so each environment must be one of each module's `environments` (or the module lists none, or sets `topLevelRelease`), and only one may release a top-level Worker |
| `deployOnPush` | comma list, `none`, or empty | empty: the first deploy environment | environments a push to `deployBranch` deploys; the rest deploy from `workflow_dispatch` |
| `deployGateVariable` | a bare variable name holding `{ENV}`, plus `<env>:<NAME>` or `<env>:none`; or empty | `DEPLOY_{ENV}_ENABLED` | the repository variable that must be `true` before an environment deploys (`{ENV}` in capitals, `-` as `_`); `<env>:none` or an empty answer: no gate |
| `deployEnvironment` | a bare name holding `{env}`, plus `<env>:<name>` | `{env}` | the GitHub environment each deploy job runs in, e.g. `{env},prd:production` |
| `applyEnvironment` | a bare name holding `{env}`, plus `<env>:<name>` | `terraform-{env}` | the GitHub environment each apply waits on |
| `deployReviewers`, `applyReviewers` | comma list of reviewers, each a login or `team:<slug>` (a team of the repository's organization), bare (every environment) or `<env>:<reviewer>`; at most 6 per environment | empty | required reviewers `setup-ci` puts on those environments, e.g. `octocat,prd:team:platform` |
| `deployVariables` | comma list of `NAME`, `<env>:NAME`, `<target>:NAME` or `<env>.<target>:NAME` (targets `backend`, `client`), `none`, or empty | empty: `client:NEXT_PUBLIC_API_URL` with cloudflare-workers | environment variables the matching deploy steps get (next build inlines `NEXT_PUBLIC_*`) |
| `deploySecrets` | scoped like `deployVariables` | empty | environment secrets the matching deploy steps get, e.g. `prd.backend:SENTRY_TOKEN` |
| `migrate` | `true`/`false`, plus `<env>:true`/`<env>:false` | `true` | with db, migrate each environment's database before its Workers deploy, e.g. `true,prd:false` |
| `secretPrefix` | secret name start, or empty | empty | prefix of every secret, for a shared repository |
| `secretNames` | comma list of `<default name>:<name>` or `<env>:<default name>:<name>` | empty | a name per secret; an `<env>:` entry names it for that environment's plan, apply and deploy jobs only, e.g. `prd:NEON_PLAN_API_KEY:NEON_PLAN_PRD` |
| `variableNames` | the same shape | empty | a name per variable, e.g. `CLOUDFLARE_ACCOUNT_ID:CF_ACCOUNT` or `prd:CLOUDFLARE_ACCOUNT_ID:CF_ACCOUNT_PRD` (a per-environment account) |
| `setupScript` | path from the project root, outside `.github/workflows`, or empty | empty: `.github/bin/setup-ci` | where the gh script is written |
| `ciEnv` | comma list of `<NAME>:<value>`, value letters, digits and `. _ ~ : / @ % + = ? & # -` | empty | variables ci's checks job sets, written into the workflow (test values, never secrets); see "CI test values" |
| `deployWorkerVars` | comma list of `[<scope>:]<NAME>`, each optionally followed by `=output:<o>`, `=var:<V>`, `=key:<K>` or `=value:<v>`; scoped like `deployVariables` | empty | Worker variables each deploy sets with `--var`; see "Worker variables and secrets at deploy" |
| `deployWorkerSecrets` | comma list of `[<scope>:]<NAME>`, each optionally followed by `=output:<o>` or `=key:<K>`; scoped like `deploySecrets` | empty | Worker secrets each deploy uploads with `--secrets-file` |
| `driftCheck` | boolean | `false` | each tf-plan job checks that the Hyperdrive ids and bucket names its root outputs are the ones `db` and `storage` record; see "Checking the recorded answers" |
| `planPaths` | comma list of path filters (`!` to exclude), from the project root | empty | more paths that run tf-plan, e.g. `apps/*/wrangler.jsonc` for a root that reads it |
| `projectPath` | relative path (letters, digits, `. _ -` separated by `/`, no `.` or `..` segment), or empty | empty: the project is the repository root | the project's directory from its repository root: steps run from it, paths start with it, and `sync-workflows` copies the workflows to the root (see "A project that is a folder of its repository") |

An `<env>` an answer names must be one of the environments that answer
covers (deploy environments, or Terraform's for the apply answers), or the
render is refused. Secret and variable names are letters, digits and `_`,
not starting with a digit or `GITHUB_`: GitHub refuses those, so the
module does too, e.g. `github-actions: the secret GITHUB_TOKEN is a name
GitHub refuses: letters, digits and underscores, not starting with a digit
or GITHUB_.`

## Changing it later

```sh
anbase upgrade github-actions --answer github-actions.runner=ubuntu-22.04              # dry run
anbase upgrade github-actions --answer github-actions.runner=ubuntu-22.04 --apply
anbase upgrade github-actions --answer github-actions.workflowNames=deploy:release --apply
```

- Upgrading from `github-actions` 0.1.0: with `audit` applied, ci's checks
  job gains `AUDIT_CURSOR_KEY` (a public test key; see "CI test values"),
  and the Terraform workflows follow `terraform` 0.2.0. Every other new
  answer changes nothing until you set it.
- Adding or removing `db`, `terraform`, `backend-workers`,
  `cloudflare-workers`, `turborepo`, `biome` or `anbase`, or changing their
  answers (a new Workers environment, `db.appRole`), rewrites the workflows
  in the same run.
- A workflow you edited is kept (`<path> has local changes; leaving it
  untouched.`); `anbase upgrade` merges it with the new render instead.
- A workflow anbase stops generating (renamed, its module removed, or a
  newer CLI's template that no longer writes it) is deleted while
  unedited, since a stale file keeps running on GitHub:
  `anbase upgrade` lists it under `Owned files no longer generated` as
  `delete <path> (github-actions)`, and `--apply` deletes it. An edited one
  is listed as `edited` and left in place; delete it by hand if it should
  stop running, or pass `--keep <path>` to keep it as your own.
- New secrets or variables a change needs: run `bash .github/bin/setup-ci`
  again.
- `anbase remove github-actions` deletes the unedited files and keeps edited
  ones. Environments, secrets and variables on GitHub stay.

## Gotchas

- **A lockfile written against local Verdaccio cannot install on a runner**:
  `bun.lock` records full tarball URLs. ci fails at "Require a registry the
  runner can reach" (a step generated only while `anbase.registry` is
  `verdaccio`, the setting for testing unpublished anbase builds), and
  `anbase add`/`upgrade` warn. Fix: `anbase upgrade anbase --answer
  anbase.registry=npm --apply`, make sure `bunfig.toml` no longer names the
  local registry, then `bun install` to rewrite `bun.lock`. With the default,
  `npm`, there is no such step and the install needs no secret.
- **A secret or variable name must not start with `GITHUB_`**: GitHub rejects
  it with HTTP 422, so `secretPrefix`, `secretNames` and `variableNames`
  refuse one.
- **Pull requests from forks get no secrets**, so every tf-plan
  job fails there; run it from a branch of the repository. ci installs from
  npm without a secret, so it runs on a fork's pull request too.
- **A private registry token (`TF_TOKEN_<host>`) is a repository secret**,
  since the plan jobs need it too: like the plan credentials, anyone with
  push access can read it. Use a token that can only read the registry.
- **Private repositories and GitHub plans** decide what `setup-ci` can set
  (docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments):

  | Feature | Public repository | Private repository |
  |---|---|---|
  | Environments | every plan | Pro (personal) or Team (organization), and Enterprise |
  | Environment secrets | every plan | Pro, Team or Enterprise |
  | Environment variables | every plan | Pro, Team or Enterprise |
  | Deployment branch rules | every plan | Pro, Team or Enterprise |
  | Required reviewers, wait timer | every plan | Enterprise only |

  On a plan without one of these, `setup-ci` stops at the first refusal with
  GitHub's answer. Leave `applyReviewers`/`deployReviewers` empty below
  Enterprise on a private repository. Without environments, the write
  credentials cannot be kept off other branches by GitHub at all; the
  workflows still check the branch in each apply and deploy job's `if`.
- **A job naming an environment GitHub does not have creates it with no
  rules**, so run `setup-ci` before the first deploy or apply; the jobs'
  own branch check stays either way.
- **By default tf-apply re-plans and applies in one job**: reviewers approve
  the run, not a saved plan. Read the tf-plan run on the same commit before
  approving, or set `applyMode=saved` so the apply is the plan they read.
- **The plan runs with `-lock=false`**: the read-only state keys cannot
  write the lock object. Applies take the lock.
- **Terraform with `local` state gets no plan or apply workflow** (a warning
  says so): CI cannot reach the state.
- **Deploying a client build needs its `NEXT_PUBLIC_*` values at build
  time**: set them as environment variables (`deployVariables`) in each
  deploy environment, or the build inlines `undefined`.
- **A deploy deletes the Worker variables wrangler.jsonc does not hold.**
  Set runtime variables through `deployWorkerVars` (or the Workers module's
  config), never by hand in the dashboard.
- **`terraform.terraformBinary` set to a path** (e.g. `/opt/bin/terraform`)
  works on your machine but not on a runner, so the Terraform
  workflows are skipped and a warning says so; use `terraform` or `tofu`.
- **Two deploy environments cannot both release one app's top-level
  Worker**: give the Workers module `environments`, or deploy one of them.
- **Workers modules with different environments** (backend `stg,prd`,
  client `stg`): with `deployEnvironments` empty, `deploy-stg` releases
  both and `deploy-prd` the backend only. Setting `deployEnvironments`
  to `stg,prd` is refused (`github-actions: deployEnvironments lists prd,
  which is not one of cloudflare-workers.environments (stg)`), since a set
  list releases every Workers module in every job.
- **A change the workflows cannot render with is refused before anything
  is written.** `anbase add` (including `--force` on another module) and
  `anbase remove` render the workflows against the manifest the command
  would leave first, so dropping an environment `deployEnvironments`
  names, or removing `turborepo` while `checks` lists `typecheck`, exits 1
  with the answer to change and the project untouched:

  ```text
  $ anbase add backend-workers --force --answer backend-workers.environments=stg
  error github-actions: deployEnvironments lists prd, which is not one of backend-workers.environments (stg); add it there, or deploy only those.
         Change the answer, or the recorded one in .anbase/manifest.json, then re-run. Nothing was applied.
  $ anbase add github-actions --force --answer github-actions.deployEnvironments=stg
  $ anbase add backend-workers --force --answer backend-workers.environments=stg
  ```

  `--answer` takes only modules the run applies, so change the
  `github-actions` answer on its own run first (or clear it, `--answer
  github-actions.deployEnvironments=`, to follow the Workers modules).
- **An `upgrade` layout applies to the workflows too.** With
  `upgrade.layout` (or an `upgrade.files` entry) in `anbase.config.ts`, the
  workflows are written in it, and a re-apply, a sibling change or `anbase
  remove` still recognises an unedited workflow in that layout (or as
  written before the layout was set) and updates or deletes it.

## Don't hand-roll this

Never hand-write these workflows, their pins or their permissions in a
project, and never edit a generated workflow to change a name, branch,
runner or secret: each is an answer. Change it with `anbase upgrade
github-actions --answer ... --apply`, and file a request against anbase when
something you need is not one.
