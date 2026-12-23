---
name: anbase-terraform
description: Use when a project on Cloudflare Workers and/or Neon needs its cloud resources in Terraform (or OpenTofu) - a remote state backend (R2, S3 or local), one scoped Cloudflare API token per job instead of one all-powerful token, a Neon Postgres project per environment, a least-privilege app role created in SQL, a Hyperdrive in front of the database, an R2 bucket per environment, or Worker shells that wrangler deploys into - and when feeding the Hyperdrive ids and bucket names Terraform creates back into the Worker config. Trigger phrases - "terraform", "opentofu", "infra as code", "state bucket", "scoped Cloudflare tokens", "Neon project per environment", "Hyperdrive id", "anbase add terraform". The `terraform` module of @anbase/cli generates and maintains this tree; it should be generated with `anbase add terraform` and changed through `anbase upgrade`, never hand-written or hand-edited in a project.
---

# terraform (an `anbase` CLI module)

`anbase add terraform` writes a Terraform tree for the project's cloud
resources: one root per environment, each with its own state; a `bootstrap`
root that creates the state bucket and issues one Cloudflare token per job;
child modules for Neon, the app role, Worker shells, Hyperdrive and R2; and
the scripts that load credentials from a keys dir and hand Terraform's
outputs back to the Worker config. Which resources appear follows the other
modules the project has (`db`, `storage`, `backend-workers`,
`cloudflare-workers`), in either apply order. Nothing is applied for you:
`terraform apply` stays a step you run.

See the `anbase` skill for how to install anbase and how to propose changes,
and `anbase-cli` for `anbase add`/`upgrade` in general. A project's own
agents hand changes to the tree to the `anbase-terraform` agent.

## When to use it, and when not

- Use it for a project whose database is on Neon and/or whose Workers run on
  Cloudflare, when the resources must be reproducible, reviewed in a plan, and
  reached with narrowly scoped credentials.
- Skip it when the platform already owns the resources (a PaaS database, a
  dashboard-managed Worker the team does not want in state), or when the
  project uses neither: `edge=none` plus `database=none` is refused, since
  there would be nothing to manage.
- Out of scope, by design: generating DNS records, Worker routes or email
  sending resources (zone-specific, and a zone change is a human decision)
  and running `apply`. The project keeps those in its own `.tf` files or
  roots, and the module issues the tokens they need and runs them in CI
  (see "Resources the project manages itself"). A project whose resources
  already exist adopts them instead of recreating them (see "Adopting
  existing resources").

## Adding it

```sh
anbase add terraform                                  # defaults: dev,prd on R2 state, Cloudflare + Neon
anbase add terraform --answer terraform.environments=stg,prd --answer terraform.topLevelEnvironment=prd
```

`anbase add terraform` to an `api` project writes, under `infra/terraform/`:

```text
.gitignore                  .terraform/, *.tfstate, *.tfplan, *.tfvars, override files
bin/tf                      runs terraform with credentials from the keys dir
bin/ci-keys                 CI: writes named env vars into the keys dir
bin/write-token-keys        copies bootstrap's issued secrets into the keys dir
bootstrap/                  state bucket + its scoped keys; this root's own state stays local
envs/dev/, envs/prd/        one root per environment, state in the bucket
modules/neon/               Neon project, owner role, default branch
```

With more modules applied, more appears:

| Applied | Each environment root gets | Also written |
|---|---|---|
| `db` with `db.appRole` (or `terraform.appRole`) | the role, `LOGIN` with a 40-character alphanumeric password, created through the `postgresql` provider | `modules/postgres/`, the `app_database_url` output |
| `backend-workers` | a shell for the backend Worker each wrangler target of that environment deploys (`<workerName>-<env>`), with the tags and Workers Logs setting a deploy writes | `modules/workers/`, the `workers` token, `bootstrap/tokens.tf` |
| `backend-workers` + `db` (Neon) | a Hyperdrive to the direct (non-pooled) host, as the app role when there is one | `modules/hyperdrive/`, the `hyperdrive` token, `bin/sync-answers` |
| `backend-workers` + `storage` | an R2 bucket: the name `storage.r2Buckets` gives that target, else `<namePrefix>-<env>-<r2BucketSuffix>`, in storage's `r2Jurisdiction` | `modules/r2/`, the `r2` token, `bin/sync-answers` |
| `cloudflare-workers` | a shell for the client Worker, named as its deploy names it | `modules/workers/` |
| nothing (the `r2Buckets` answer) | a bucket per `<env>:<bucket>` entry, with the CORS and lifecycle rules `r2Cors`, `r2CorsHeaders` and `r2Lifecycle` give it (see "Buckets of its own") | `modules/r2-bucket/`, the `r2` token |

A Worker shell holds only the name, tags and Workers Logs setting; wrangler
still deploys the code, versions and bindings. A root owns a Worker's
`env.<env>` target when the Workers module lists that environment, and the
top-level Worker (`<workerName>`, what a deploy without `--env` releases) only
in the root `topLevelEnvironment` names. With `preventDestroy` off for an
environment, its root sources `modules/neon-destroyable` and
`modules/r2-destroyable` instead: a lifecycle block takes no variable, and
switching between the two keeps every resource address.

## First apply

Prerequisites: `terraform` 1.11 or newer (or the `terraformBinary` you set),
`bash`, `jq`, a Cloudflare root token (one that can create API tokens and R2
buckets), a Neon API key.

```sh
mkdir -p ~/.keys && chmod 700 ~/.keys
printf '%s' '<cloudflare account id>' > ~/.keys/.APP_CLOUDFLARE_ACCOUNT_ID
# put the Neon API key in ~/.keys/.APP_NEON_API_KEY and the root token in ~/.CLOUDFLARE_ROOT_API_TOKEN (mode 600, never echoed)

cd infra/terraform
bash bin/tf -chdir=bootstrap init
bash bin/tf -chdir=bootstrap apply          # state bucket + tokens, as the root token
bash bin/write-token-keys                   # issued secrets -> ~/.keys (mode 600)

for env in dev prd; do
  terraform -chdir=envs/$env providers lock -platform=linux_amd64 -platform=darwin_arm64
  bash bin/tf -chdir=envs/$env init
  bash bin/tf -chdir=envs/$env apply
done

bash bin/sync-answers                       # Hyperdrive ids + bucket names -> db/storage answers
```

`APP_` stands for `keysPrefix` (the app name in capitals, then `_`). The
lock command reaches the registry; commit each `.terraform.lock.hcl` with the
tree (`bootstrap` gets one from its first `init`; run the same `providers
lock` there for the second platform).

Provider lock files:

- anbase never writes or runs a lock: `terraform providers lock` needs the
  terraform binary and the registry, and the lock is the project's record
  of the provider builds it reviewed. Terraform's own guidance is to
  commit it, so a provider change goes through review
  (developer.hashicorp.com/terraform/language/files/dependency-lock).
- `init` then installs the locked version and refuses a package whose
  checksum the lock does not list. `terraform init -lockfile=readonly`
  also refuses to change the lock, which suits CI: a missing or stale lock
  fails the job instead of being rewritten on the runner.
- `-platform` lists every OS a root runs on: here a Linux runner
  (`linux_amd64`) and an Apple-silicon laptop (`darwin_arm64`). Terraform's
  docs recommend `providers lock` with each platform so the lock holds the
  checksums every one of them installs against; add any other platform
  your team uses.
- To move a provider within its constraint, `terraform init -upgrade`, then
  `providers lock` again, and commit the new lock.
- The default constraints (`anbase list terraform` prints them under
  `providerVersions`) stay on provider versions reviewed before a release
  (licence, maintenance, advisories);
  a `providerVersions` or `providerSources` answer moves a root outside
  that review, and the project owns the choice.

`bootstrap/terraform.tfstate` holds the issued tokens and is gitignored:
keep a backup, since only it can reissue a token's secret.

Then run the migrations as the owner role Neon created. Its URL is the
sensitive output `owner_database_url`
(`bash bin/tf -chdir=envs/dev output -raw owner_database_url`); give it to the
migration job as the variable `drizzle.config.ts` reads (`db.migrationUrlEnv`,
`DATABASE_MIGRATION_URL` while `db.appRole` is set), from a secret store, never
a committed file. The migrations grant the app role its privileges; Terraform
only creates it.

## Answers

Every answer is recorded in `.anbase/manifest.json`. Empty text means
"derive it" where the table says so. A per-environment answer takes a bare
value for every environment plus `<env>:<value>` to override one, e.g.
`true,dev:false`.

| Answer | Type | Default | Effect |
|---|---|---|---|
| `dir` | relative path | `infra/terraform` | where the tree is written |
| `envsDir` | relative path, not starting with `bootstrap`, `modules` or `bin` | `envs` | the environment roots are `<dir>/<envsDir>/<env>` |
| `environments` | comma list, at least one | `dev,prd` | one root per environment |
| `topLevelEnvironment` | empty or one of `environments` | empty | the root that also owns the top-level Workers and whose outputs feed the bare `db.hyperdriveIds`/`storage.r2Buckets` entries |
| `stateBackend` | `r2`, `s3`, `local` | `r2` | `r2`: bootstrap creates the bucket and a read-only and a read-write key scoped to it; `s3`: an existing AWS bucket, credentials from the AWS environment; `local`: `terraform.tfstate` next to each root |
| `stateBucket` | bucket name (3-63 characters) or empty | `<namePrefix>-tfstate` | the state bucket |
| `stateKeyPrefix` | relative path or empty | empty | state key `<prefix>/<env>/terraform.tfstate`, for a bucket shared by several projects |
| `stateScope` | per environment, `shared` or `environment` | `shared` | `environment` gives that root a state bucket of its own, `<stateBucket>-<env>`, with a read-only and a read-write key scoped to it, so no other root's keys can read its state (`r2` only; see "An environment's own state bucket") |
| `retainedState` | comma list of environment names, or empty | empty | environments whose own state bucket left bootstrap's config: bootstrap keeps a `removed` block with `destroy = false` for it; anbase adds and drops entries itself |
| `edge` | `cloudflare`, `none` | `cloudflare` | Worker shells, Hyperdrive and R2 per root, one token per job; `none` writes no edge resource and no Cloudflare code |
| `database` | `neon`, `none` | `neon` | a Neon project per root (and the app role); `none` adds no database, and so no Hyperdrive |
| `region` | comma list of `<target>:<region>` or `<target>:<env>:<region>` | empty | `neon:<region id>`, `r2:<location>` for the app buckets (`apac`, `eeur`, `enam`, `weur`, `wnam`, `oc`), `state:<region>` for the state bucket (an R2 location, or an AWS region for `s3`); empty leaves each to its provider (the S3 backend then reads `AWS_REGION`) |
| `namePrefix` | lowercase, digits, inner dashes, or empty | the app name | prefix of every resource name: `<prefix>-<env>` (Neon project, Hyperdrive), `<prefix>-<job>` (tokens) |
| `extraTokens` | comma list of `<job>` or `<job>:<env>`, job lowercase letters, digits and `_` | empty | tokens for resources the project manages itself, `<namePrefix>-<job>` (a `_` written `-`), keys-dir file `CLOUDFLARE_<JOB>_API_TOKEN`; each needs `tokenPolicies` entries |
| `tokenPolicies` | comma list of `<job>:account:<group>`, `<job>:zone:<zone name>:<group>` or `<job>:bucket:[<jurisdiction>/]<bucket>:<group>` | empty | permission groups added to an issued token (`tokens` or `extraTokens`), on the account, one zone looked up by name, or one R2 bucket, e.g. `workers:zone:example.com:Workers Routes Write`; a bucket takes `Workers R2 Storage Bucket Item Read` or `Workers R2 Storage Bucket Item Write`, and the token's S3 key pair is written too (see "An S3 key for one bucket") |
| `tokens` | comma list of `<job>` or `<job>:<env>`, or empty | empty | the Cloudflare jobs bootstrap issues (`workers`, `hyperdrive`, `r2`, `plan`, `deploy`); empty is the jobs the roots use plus `plan` and, with Worker shells, `deploy`. `<job>:<env>` issues a token for one environment: `plan:<env>` and `deploy:<env>` for CI, and `workers:<env>`, `hyperdrive:<env>`, `r2:<env>` for that root, which `bin/tf` reads before the job's shared one. A list must include every job the roots use, once for every root or once per environment |
| `keysDir` | absolute or `~/` path | `~/.keys` | where the scripts read and write credentials; `<keysPrefix>KEYS_DIR` overrides it per run |
| `keysPrefix` | capitals, digits, `_`, or empty | the app name in capitals, then `_` | every credential file is `.<keysPrefix><NAME>` |
| `rootTokenFile` | absolute or `~/` path | `~/.CLOUDFLARE_ROOT_API_TOKEN` | the root token, which only bootstrap reads |
| `terraformBinary` | a command or a path to one | `terraform` | what the scripts run, e.g. `tofu` |
| `appRole` | Postgres identifier or empty | `db.appRole` | the role Terraform creates and Hyperdrive connects as; with neither set, Hyperdrive connects as the Neon owner (a warning says so) |
| `terraformVersion` | version constraint(s) | `>= 1.11` | `required_version` of every root |
| `providerVersions` | comma list of `<provider>:<constraint>` | empty | replaces a provider's version constraint (see "Providers") |
| `providerSources` | comma list of `<provider>:<source>` | empty | replaces a provider's source, `[<host>/]<namespace>/<type>` (see "Providers") |
| `postgresVersion` | per environment, 14-18 | `17` | each Neon project's Postgres major version; changing it replaces the project |
| `neonOrgId` | Neon org id or empty | empty | the organization that owns the projects |
| `neonProjectName` | comma list of `<env>:<name>`, name letters, digits, spaces, `.`, `_`, `-` | empty | an environment's Neon project name, e.g. `dev:legacy app` to keep an adopted project's own name; renamed in place, no data moves |
| `neonDatabaseName` | per environment, Postgres identifier, or empty | `db.database` (else `app`) | the database each Neon project is created with and Hyperdrive and `owner_database_url` connect to, e.g. `app,dev:legacy_db`; `neonOwnerRole` defaults to `<database>_owner` per environment. Changing it replaces the project |
| `neonBranchName` | per environment, letters, digits, `_`, `-`, or empty | the environment's name | each project's default branch, e.g. `dev:main` |
| `neonOwnerRole` | Postgres identifier or empty | `<database>_owner` | the role that owns the database, which migrations run as |
| `neonComputeUnits` | per environment, `<min>-<max>` | empty (Neon's) | autoscaling limits of each project and its primary compute, e.g. `0.25-1,prd:1-4` |
| `neonHistoryRetentionSeconds` | per environment, seconds | empty (Neon's) | point-in-time restore window, e.g. `86400,prd:604800` |
| `preventDestroy` | per environment, `true` or `false`, plus `state:<value>` | `true` | `lifecycle.prevent_destroy` on the Neon projects, the app buckets and an environment's own state bucket, and what a part that leaves a root does (see "Taking resources out of a root"); the shared state bucket is guarded while any environment is, unless `state:false` |
| `hyperdriveCaching` | per environment, `true` or `false` | `false` | let Hyperdrive cache query results |
| `r2BucketSuffix` | lowercase, digits, inner dashes | `files` | last part of a derived bucket name |
| `r2Buckets` | comma list of `<env>:<bucket>[:<location>[:<jurisdiction>]]`, location empty or an R2 location, jurisdiction `eu`, `fedramp` or `us` | empty | buckets a root creates on its own, apart from storage's, for any backend; location defaults to the root's `r2` region (see "Buckets of its own"). Names are unique on the account: one repeated across environments, or equal to a storage or state bucket, is refused |
| `r2Cors` | `;`-separated `<env>:<bucket>:<methods>:<origins>`, methods comma list of `GET`, `PUT`, `POST`, `DELETE`, `HEAD`, origins comma list of `http(s)://host[:port]` or `*` | empty | one CORS rule per entry on a bucket the root creates (one `r2Buckets` lists, or the root's storage bucket); listing any replaces the bucket's whole CORS policy |
| `r2CorsHeaders` | `;`-separated `<env>:<bucket>:<headers>`, headers comma list or `*` | empty | request headers every CORS rule of that bucket allows, e.g. `content-type` for browser uploads |
| `r2CorsExposeHeaders` | the same shape | empty | response headers every CORS rule of that bucket lets the page read, e.g. `ETag`, which a browser multipart upload through presigned URLs needs |
| `r2CorsMaxAge` | comma list of `<env>:<bucket>:<seconds>`, 0-86400 | empty (the browser's) | how long a browser caches that bucket's CORS preflight |
| `r2Lifecycle` | comma list of `<env>:<bucket>:<prefix>:<days>`, days 1-99999 | empty | delete objects under the prefix (empty: every object) that many days after upload, on a bucket the root creates |
| `r2MultipartAbortDays` | a bare number of days plus `<env>:<bucket>:<days>`, days 1-99999 | `7` | days after which a bucket with lifecycle rules aborts an unfinished multipart upload, every such bucket or one |
| `retained` | comma list of `<env>:<part>` (a Worker is `<env>:workers/<worker name>`) | empty | parts that left a root's config: it keeps their provider configuration and a `removed` block (see "Taking resources out of a root"); anbase adds and drops entries itself |
| `release` | comma list of `<env>:<part>`, each also in `retained` | empty | kept parts to destroy rather than leave in place |
| `imports` | comma list of `<env>:<part>` or `<env>:<part>=<id>` | empty | resources that already exist and the root adopts: an `import` block each (see "Adopting existing resources") |
| `bootstrapImports` | comma list of `state`, `state/<env>`, `token/<key>=<token id>`, `state-token/<key>=<token id>` | empty | the same for bootstrap |
| `extraRoots` | comma list of `<name>:<path under dir>` | empty | roots the project keeps by hand, which the github-actions module plans and applies like the environments (see "Resources the project manages itself") |

A bad value fails before anything is written, naming the valid range:
`terraform: region r2 must be one of apac, eeur, enam, weur, wnam, oc, not mars.`

## Providers

Each adapter declares the Terraform providers it needs; a root requires only
those of the adapters it uses.

| Adapter | Local name | Default source | Default version |
|---|---|---|---|
| `edge=cloudflare`, `stateBackend=r2` | `cloudflare` | `cloudflare/cloudflare` | `~> 5.25` |
| `database=neon` | `neon` | `kislerdm/neon` | `= 0.18.0` |
| `database=neon` (app role) | `postgresql` | `cyrilgdn/postgresql` | `~> 1.27.0` |
| `database=neon` (app role) | `random` | `hashicorp/random` | `~> 3.9.1` |

`kislerdm/neon` is pinned exactly: its repository is archived, so only the
one version anbase reviewed is trusted, until the module moves to Neon's own
provider. Since `terraform` 0.3.1 (was `~> 0.18.0`); `anbase upgrade
terraform` updates `envs/<env>/versions.tf`, and a lock that already holds
0.18.0 needs no change.

Override either field per provider, for another publisher or a private
mirror (Terraform's `provider_installation`, or an OpenTofu registry):

```sh
anbase upgrade terraform --answer 'terraform.providerVersions=cloudflare:~> 5.26' --apply
anbase upgrade terraform --answer 'terraform.providerSources=neon:registry.example.com/mirror/neon' --apply
```

The `neon` provider's repository, `kislerdm/terraform-provider-neon`, is
archived upstream, and Neon's docs call it community-maintained. Neon's own
`neondatabase/terraform-provider-neon` exists but is not on the registry yet.
Once it is, switching is one answer, with no file edited by hand:

```sh
anbase upgrade terraform --answer terraform.providerSources=neon:neondatabase/neon --answer 'terraform.providerVersions=neon:~> 1.0' --apply
bash infra/terraform/bin/tf -chdir=infra/terraform/envs/dev init -upgrade
```

Check the new provider's schema against `neon_project`'s attributes first;
a provider that renames them fails `terraform validate`.

## Feeding the outputs back

Each root outputs `neon_project_id`, `owner_database_url` (sensitive), and,
when present, `app_database_url` (sensitive), `worker_names`,
`hyperdrive_id` and `r2_bucket`. `bin/sync-answers` reads the last two from
every root and runs:

```sh
bunx --no-install anbase upgrade \
  --answer "db.hyperdriveIds=dev:<id>,prd:<id>" \
  --answer "storage.r2Buckets=dev:<bucket>,prd:<bucket>" \
  --apply
```

so the backend Worker's `wrangler.jsonc` binds what Terraform created (the
`topLevelEnvironment` root's values go in as the bare entry). A bucket name
the project set in `storage.r2Buckets` is the name Terraform creates, so the
script writes the same name back. It uses the project's own `@anbase/cli`
devDependency; run it after every root is applied, since both answers need
a value for each backend Worker environment.

## Changing it later

Every change goes through `anbase upgrade`, which re-renders the tree and
merges it with your copy.

Upgrading from `terraform` 0.1.0: every root with a Hyperdrive gains
`port = 5432` in its module call (the dry run lists `envs/<env>/main.tf`
and `modules/hyperdrive/*.tf`). It matches the port Hyperdrive already
stores, so the next plan is a no-op there where it used to show
`5432 -> null`. Nothing else moves until you set a new answer.

```sh
anbase upgrade terraform --answer terraform.environments=dev,stg,prd            # dry run: envs/stg/* listed as new
anbase upgrade terraform --answer terraform.environments=dev,stg,prd --apply
anbase upgrade db --answer db.appRole=app_user --apply                          # the tree follows: modules/postgres, Hyperdrive as app_user
```

- Adding or removing `db`, `storage`, `backend-workers` or
  `cloudflare-workers` (or changing their answers) rewrites the tree in the
  same run.
- A generated file you edited is left as it is, with `<path> has local
  changes; leaving it untouched.`; `anbase upgrade` shows it as `merged` or
  `conflict` instead.
- A root that is no longer generated (an environment dropped from
  `environments`, or `bootstrap` once nothing needs it) is never deleted,
  and neither are the shared `modules/` and `bin/` files it still uses:
  `<root> is no longer generated and was left in place, with the shared
  modules and scripts it uses: run terraform destroy there if its resources
  should go, then delete the directory.`
- A root that moved (`dir` or `envsDir` changed) keeps its state, so the
  old directory is left in place and the warning says how to finish:
  - remote state (R2, S3): the new root uses the same state key, so never run
    terraform in the old one (a destroy there destroys what the new root
    manages); `init` the new root, then delete the old directory:
    `<old> moved to <new>, which uses the same remote state: never run terraform in <old> (a destroy there destroys what <new> manages). Initialise <new> with bin/tf -chdir=<new> init, then delete <old>.`
  - local state (and always `bootstrap`): move `terraform.tfstate` from the
    old directory into the new one before running terraform there.
- Moving off R2 state (`stateBackend` to `s3` or `local`) while bootstrap
  still exists leaves bootstrap a `removed { from = cloudflare_r2_bucket.tfstate }`
  block instead of the bucket: its next apply lets go of the bucket, and
  destroys it only while the state bucket is unguarded (`preventDestroy`
  false everywhere, or `state:false`). Move every root's state off the
  bucket before that apply.
- State files, lock files and `.terraform/` are never written or removed.
- `anbase remove terraform` deletes the generated files it still finds
  unedited, keeps edited ones and all state, and destroys nothing: run
  `terraform destroy` in each root first if the resources should go.

### Taking resources out of a root

When a part's resources leave a root that is still generated (`anbase remove
backend-workers` or `storage`, `db.appRole` cleared, `database=none`, an
environment dropped from a Workers module), they may still be in that root's
state. Deleting the module call alone would make the next routine `apply`
destroy them, since `prevent_destroy` only guards what is still in the config.
So the root instead keeps the part's provider configuration (and bootstrap
keeps its token) and gets a `removed` block:

```hcl
removed {
  from = module.hyperdrive
  lifecycle {
    destroy = false
  }
}
```

The next `apply` then stops managing those resources and leaves them in
place ("will no longer be managed by Terraform, but will not be destroyed").
Parts: `hyperdrive`, `r2` and one `workers/<worker name>` per Worker
(Cloudflare: each Worker shell is its own module call,
`module.worker_<name with _ for ->`, so one Worker can leave while the others
stay; a `removed` block cannot name one `for_each` instance), `neon` and
`app-role` (Neon). A Worker leaves a root when its Workers module is
removed, drops that environment, is renamed, or `topLevelEnvironment` moves
the top-level Worker to another root (the Worker still exists, so `terraform
import` it in its new root before that root's apply, or the apply fails
creating a Worker of the same name).

| Environment | Removed block | Next apply |
|---|---|---|
| guarded (`preventDestroy` true, the default) | `destroy = false` | leaves the resources in place, no longer managed |
| guarded, and `terraform.release` names `<env>:<part>` | `destroy = true` | destroys them |
| `preventDestroy` false for it | `destroy = true` | destroys them |
| `app-role` without the `neon` part in the root | `destroy = false`, always | the role goes with the Neon project; without it there is no server to drop it on |

- `anbase add`, `add --force` and `remove` record each such part in
  `terraform.retained` for you, and warn:
  `terraform: infra/terraform/envs/prd no longer manages module.worker_app_backend_prd (workers/app-backend-prd): the next apply stops tracking it and leaves it in place. Once that apply has run, drop prd:workers/app-backend-prd from terraform.retained. To destroy it instead, add prd:workers/app-backend-prd to terraform.release first.`
- `anbase upgrade` cannot record an answer by itself, so it refuses such a
  change before writing anything and names the answer to pass in the same
  command:
  `Refusing to upgrade: terraform: this upgrade takes prd:workers/app-backend-prd, prd:hyperdrive out of their roots' config. Pass --answer terraform.retained=prd:workers/app-backend-prd,prd:hyperdrive in the same run: ...`
- `release` only names kept parts: an entry with no matching `retained`
  entry, or for an environment not listed, is refused by `anbase upgrade`,
  and `add`/`remove` drop it for you, so a release never outlives the part
  it was for.
- A part that comes back (the module is added again) is dropped from
  `retained` and `release` for you, with a warning: if the `apply` with its
  removed block already ran, terraform no longer tracks the old resources,
  so `terraform import` them before the next apply or it creates new ones.
- `anbase remove terraform` with entries still in `retained` warns that
  those removed blocks are gone with it: run each root's apply first.
- When the recorded answers no longer render (a rule tightened since),
  anbase cannot tell what leaves a root: `add` warns, `upgrade` lists it
  as a step, and adding or removing another module refuses until the
  terraform answers are fixed.
- Once the `apply` has run, retire the entries:

```sh
bash infra/terraform/bin/tf -chdir=infra/terraform/envs/prd apply     # you run this: forgets (or destroys) the kept parts
anbase upgrade terraform --answer terraform.retained= --apply           # or the entries still pending
```

## Adopting existing resources

A project whose Neon projects, Hyperdrive configs, buckets, Workers or tokens
already exist (made in the dashboard, by a script, or by a hand-written
Terraform tree) adopts them instead of letting Terraform create new ones.
Nothing is imported by anbase: each entry becomes an `import` block
(Terraform 1.5 or newer; the roots require 1.11), and your next
`plan` lists each resource as `will be imported` before any apply.

```sh
anbase upgrade terraform \
  --answer 'terraform.imports=dev:neon=<neon project id>,dev:hyperdrive=<hyperdrive id>,dev:r2,dev:workers/app-backend-dev' \
  --answer 'terraform.bootstrapImports=state,token/workers=<token id>' --apply
bash infra/terraform/bin/tf -chdir=infra/terraform/envs/dev plan   # review: "N to import", no destroy
```

`envs/<env>/imports.tf` and `bootstrap/imports.tf` hold the blocks:

```hcl
import {
  to = module.hyperdrive.cloudflare_hyperdrive_config.this
  id = "${var.cloudflare_account_id}/<hyperdrive id>"
}
```

| Entry | Address it fills | Import id | Id in the entry |
|---|---|---|---|
| `<env>:neon=<id>` | `module.neon.neon_project.this` | the Neon project id | required |
| `<env>:app-role` | `module.postgres.postgresql_role.this` | the role name | none: `appRole` |
| `<env>:hyperdrive=<id>` | `module.hyperdrive.cloudflare_hyperdrive_config.this` | `<account id>/<hyperdrive id>` | required |
| `<env>:r2` | `module.r2.cloudflare_r2_bucket.this` | `<account id>/<bucket>/<jurisdiction or default>` | none: from the config |
| `<env>:r2/<bucket>` | `module.r2_<bucket, - as _>.cloudflare_r2_bucket.this` (a bucket `r2Buckets` lists) | `<account id>/<bucket>/default` | none |
| `<env>:workers/<name>[=<id>]` | `module.worker_<name, - as _>.cloudflare_worker.this["<name>"]` | `<account id>/<id or name>` (the Workers API takes either) | optional |
| `state`, `state/<env>` | `cloudflare_r2_bucket.tfstate`, `cloudflare_r2_bucket.tfstate_<env>` | `<account id>/<bucket>/default` | none |
| `token/<key>=<id>` | `cloudflare_account_token.api["<key>"]` | `<account id>/<token id>` | required |
| `state-token/<key>=<id>` | `cloudflare_account_token.state["<key>"]` | `<account id>/<token id>` | required |

The import ids are the providers' own (cloudflare/cloudflare 5.25
`ImportState`, kislerdm/neon 0.18 and cyrilgdn/postgresql 1.27 docs). An
entry the root does not render warns and writes nothing: `terraform: imports
names dev:r2, which that root does not render, so nothing imports it; drop
the entry.` Import blocks are idempotent, so they can stay until the apply
has run; then drop the entries (`--answer terraform.imports=`).

- **An imported token has no value in state**, so `bin/write-token-keys`
  skips it (`skipped ... (no value in state, e.g. an imported token)`):
  keep the secret you already have in the keys dir.
- **The app role gets a new password** on adoption: `random_password` is
  imported by its value, which never goes in config, so Terraform creates a
  new one and updates the role and Hyperdrive in the same apply.
- **A hand-written tree whose state already holds the resources** moves them
  instead: write a `moved.tf` in the root (a file anbase never touches) with
  one block per resource, from the old address to the one in the table
  above, and delete it once the apply has run:

  ```hcl
  moved {
    from = module.cloudflare.cloudflare_hyperdrive_config.this
    to   = module.hyperdrive.cloudflare_hyperdrive_config.this
  }
  ```

  Resources the generated tree does not hold (DNS records, routes) stay in
  the project's own `.tf` files next to the generated ones, at the same
  address, or leave the state with a `removed` block the project writes.
- **Match what exists, or the plan changes it**: a Neon database name other
  than `db.database` is `neonDatabaseName`, and an adopted project's own
  name and branch are `neonProjectName` and `neonBranchName`, each set for
  that environment alone (`dev:legacy_db`), so a new `prd` keeps the
  defaults; token jobs, names and extra groups are `tokens`, `extraTokens`
  and `tokenPolicies`; bucket names are `storage.r2Buckets` (or
  `r2Buckets`). Read the plan for every `~` before applying.

  ```sh
  anbase upgrade terraform \
    --answer 'terraform.imports=dev:neon=<neon project id>' \
    --answer 'terraform.neonProjectName=dev:legacy app' \
    --answer terraform.neonDatabaseName=dev:legacy_db \
    --answer terraform.neonBranchName=dev:main --apply
  ```

## Buckets of its own

Use `r2Buckets` for a bucket that is not storage's: a backend in a Cloudflare
Container or on a server (which reaches R2 over its S3 API, not a Worker
binding), a media bucket a browser plays from through signed URLs, or a
scratch bucket whose objects expire. It needs no other module. The bucket
`storage` derives for the backend Worker (`<namePrefix>-<env>-<r2BucketSuffix>`)
is not listed here (naming it is refused), but the rule answers below can
name it: it then moves from `modules/r2` to the bucket module, keeping its
address (`module.r2.cloudflare_r2_bucket.this`), so run `bin/tf -chdir=<root>
init` before the next plan.

```sh
anbase upgrade terraform \
  --answer terraform.r2Buckets=dev:app-media-dev,prd:app-media:weur \
  --answer 'terraform.r2Cors=prd:app-media:GET,HEAD:https://example.com;prd:app-media:PUT:https://example.com' \
  --answer 'terraform.r2CorsHeaders=prd:app-media:content-type' \
  --answer terraform.r2Lifecycle=prd:app-media:tmp/:1 --apply
```

In a create-once project, pass the same answers to `anbase add terraform
--force` (an upgrade there never rewrites files). `envs/prd/main.tf` gets one
module call per bucket:

```hcl
module "r2_app_media" {
  source = "../../modules/r2-bucket"

  providers = {
    cloudflare = cloudflare.r2
  }

  account_id      = var.cloudflare_account_id
  name            = "app-media"
  location        = "weur"
  cors_rules      = [{ methods = ["GET", "HEAD"], origins = ["https://example.com"], headers = ["content-type"] }, { methods = ["PUT"], origins = ["https://example.com"], headers = ["content-type"] }]
  lifecycle_rules = [{ id = "delete-tmp", prefix = "tmp/", delete_after_seconds = 86400 }]
}
```

`modules/r2-bucket/` (`modules/r2-bucket-destroyable/` where `preventDestroy`
is off) holds `cloudflare_r2_bucket`, plus `cloudflare_r2_bucket_cors` and
`cloudflare_r2_bucket_lifecycle` only when the bucket has rules
(cloudflare/cloudflare 5.25 schema; lifecycle ages are seconds there, days in
the answer). Each bucket is the part `r2/<bucket>`, so `retained`, `release`
and `imports` name it like any other part (`prd:r2/app-media`), and a bucket
that leaves the answer is let go of through a `removed` block, never destroyed
while guarded.

- **A lifecycle policy replaces the bucket's rules**, R2's default one
  included ("Buckets have a default lifecycle rule to expire multipart
  uploads seven days after initiation",
  developers.cloudflare.com/r2/buckets/object-lifecycles/). A bucket with
  `r2Lifecycle` entries gets that rule back as `abort-multipart-uploads`,
  after `r2MultipartAbortDays` (7 by default, `3,prd:app-media:1` for 3
  everywhere and 1 on one bucket).
- **Browser multipart uploads through presigned URLs need `ETag`** in
  `r2CorsExposeHeaders`: the browser reads each part's ETag to complete the
  upload, and CORS hides it otherwise.
- **With `storage.directUploads`, the storage bucket needs these rules too.**
  The terraform module owns that bucket's CORS: when a root creates it
  without an `r2Cors` rule allowing `PUT`, without `ETag` in
  `r2CorsExposeHeaders`, or without `content-type` in `r2CorsHeaders` (a
  type such as `video/mp4` makes the browser send a preflight), the apply
  warns with the exact entry to add, e.g.
  `--answer terraform.r2Cors=dev:demo-dev-files:PUT:<web origin>`,
  `--answer terraform.r2CorsExposeHeaders=dev:demo-dev-files:ETag` and
  `--answer terraform.r2CorsHeaders=dev:demo-dev-files:content-type`. The
  methods, the 86400-second max age and the origin rule (`*` or an http(s)
  origin with no path) come from `@anbase/storage/cors`, the one table the
  uploads and these answers share.
- **A bucket in a jurisdiction** is `<env>:<bucket>::eu` (empty location) or
  `<env>:<bucket>:weur:eu`; its rules and import id follow it.
- **A CORS policy is one list**: `r2Cors` entries for a bucket replace any
  CORS rules set in the dashboard. A bucket with none keeps what it has.
- **Rule ids follow the prefix** (`delete-tmp` for `tmp/`, `delete-all` for
  an empty prefix), so reordering the answer changes nothing; two prefixes
  that differ only in punctuation (`tmp/`, `tmp-`) are refused.
- **The app reaches the bucket with an S3 key scoped to it**, not the
  account-wide `r2` token: see "An S3 key for one bucket".
- Adopt a bucket that already exists with `--answer
  terraform.imports=prd:r2/app-media` (import id
  `<account id>/app-media/default`).

## Resources the project manages itself

DNS records, Worker routes and email sending are zone-specific, so the
module does not generate them. The project writes them in its own `.tf`
files, in a generated root (anbase never touches a file it did not write)
or in a root of its own, and the module issues the tokens they need:

```sh
anbase upgrade terraform \
  --answer terraform.extraTokens=dns,email_send:dev \
  --answer 'terraform.tokenPolicies=dns:zone:example.com:Zone Read,dns:zone:example.com:DNS Write,dns:account:Email Sending Write,workers:zone:example.com:Workers Routes Write,plan:zone:example.com:DNS Read,email_send:account:Email Sending Write' \
  --answer terraform.extraRoots=dns:hand/dns --apply
```

- `bootstrap/tokens.tf` looks the zone up by name (`data "cloudflare_zone"`)
  and scopes the zone groups to it:
  `com.cloudflare.api.account.zone.<zone id>`
  (developers.cloudflare.com/fundamentals/api/how-to/create-via-api/).
  Group names are Cloudflare's, as the permission groups list names them
  (developers.cloudflare.com/fundamentals/api/reference/permissions/); a
  name that is not one fails bootstrap's plan.
- `extraTokens` issues `<namePrefix>-dns` and `<namePrefix>-email-send-dev`;
  `bin/write-token-keys` writes them to `.<keysPrefix>CLOUDFLARE_DNS_API_TOKEN`
  and `.<keysPrefix>CLOUDFLARE_EMAIL_SEND_DEV_API_TOKEN`. A `<job>:<env>`
  token is what `bin/tf` hands that environment's root before the shared one.
- A project file uses a token through its own provider alias and variable,
  which `bin/tf` fills from the keys dir like the generated ones:

  ```hcl
  # envs/dev/dns.tf, the project's own file
  variable "cloudflare_dns_token" {
    type      = string
    sensitive = true
    ephemeral = true
  }

  provider "cloudflare" {
    alias     = "dns"
    api_token = var.cloudflare_dns_token
  }

  resource "cloudflare_dns_record" "app" {
    provider = cloudflare.dns
    # ...
  }
  ```

- `extraRoots` names a root the project keeps by hand under `dir`; the
  github-actions module gives it a plan and an apply job like an
  environment's. It must sit outside `bootstrap`, `modules`, `bin` and the
  environment roots.

### An S3 key for one bucket

An app that reaches R2 over its S3 API (a Container, a server, a presigning
backend) needs an access key. Cloudflare's `Workers R2 Storage` groups read
and write every bucket of the account, Terraform's state bucket included; a
bucket scope limits a token to the buckets it names:

```sh
anbase upgrade terraform \
  --answer terraform.extraTokens=media \
  --answer 'terraform.tokenPolicies=media:bucket:app-media:Workers R2 Storage Bucket Item Write' --apply
bash infra/terraform/bin/tf -chdir=infra/terraform/bootstrap apply
bash infra/terraform/bin/write-token-keys
```

- `bootstrap/tokens.tf` scopes the policy to
  `com.cloudflare.edge.r2.bucket.<account id>_<jurisdiction>_<bucket>`,
  `default` when the bucket has no jurisdiction; write
  `media:bucket:eu/app-media:...` for one in the `eu` (or `fedramp`, `us`)
  jurisdiction (developers.cloudflare.com/r2/api/tokens/).
- R2 derives the key pair from the token: the access key id is the token's
  id and the secret is the SHA-256 of its value (same page). Bootstrap
  outputs them as `api_bucket_credentials`, and `bin/write-token-keys` writes
  `.<keysPrefix>CLOUDFLARE_MEDIA_ACCESS_KEY_ID` and
  `.<keysPrefix>CLOUDFLARE_MEDIA_SECRET_ACCESS_KEY` next to
  `.<keysPrefix>CLOUDFLARE_MEDIA_API_TOKEN`. Hand them to the app as its
  S3 credentials (`@anbase/storage`'s `s3CompatibleStore`) with the endpoint
  `https://<account id>.r2.cloudflarestorage.com`.
- A bucket scope takes `Workers R2 Storage Bucket Item Read` (read and list)
  or `Workers R2 Storage Bucket Item Write` (also write and delete); any other
  group is refused:
  `terraform: tokenPolicies grants Workers R2 Storage Write on bucket:app-media; a bucket scope takes Workers R2 Storage Bucket Item Read or Workers R2 Storage Bucket Item Write.`
- The bucket need not be in the tree: a bucket made elsewhere is scoped the
  same way.
- **Apply order** (not verified against a live account):
  bootstrap issues the token, and an environment root creates the bucket.
  Applying bootstrap before the bucket exists names a bucket that is not
  there yet; whether Cloudflare accepts that policy has not been checked.
  If bootstrap's apply refuses it, apply the environment root first, then
  bootstrap.
- An imported token has no value in state, so no key pair is written for it:
  keep the one you have.

## An environment's own state bucket

With the default, every root keeps its state in one bucket, reached with one
read-only and one read-write key. R2 scopes a key to a whole bucket, never to
a key prefix (developers.cloudflare.com/r2/api/tokens/), so a root whose
state other roots' keys must not read (production: its state holds the Neon
owner password) needs a bucket of its own. `stateScope` gives it one:

```sh
anbase add terraform --answer terraform.stateScope=shared,prd:environment
```

| File | What changes for `prd` |
|---|---|
| `bootstrap/main.tf` | `cloudflare_r2_bucket.tfstate_prd` named `<stateBucket>-prd`, guarded by `prd`'s `preventDestroy` |
| `bootstrap/state-tokens.tf` | tokens `ro_prd` and `rw_prd` (`<namePrefix>-tfstate-prd-ro`/`-rw`), each scoped to that bucket |
| `envs/prd/versions.tf` | `bucket = "<stateBucket>-prd"` in the backend block |
| `bin/write-token-keys` | writes `.<keysPrefix>R2_STATE_PRD_RW_*` and `.<keysPrefix>R2_STATE_PRD_RO_*` |
| `bin/tf` | reads the `R2_STATE_PRD_RW_*` keys when `-chdir` names `envs/prd`, the shared ones elsewhere |

Only `stateBackend=r2` creates buckets; any other backend refuses
`environment` (`terraform: stateScope gives prd a state bucket of its own,
which stateBackend s3 cannot create; ...`). With `s3`, limit each
environment's AWS credentials to its own state key instead.

Moving an existing root's state (the dry run prints these steps):

```sh
bash infra/terraform/bin/tf -chdir=infra/terraform/envs/prd state pull > prd.tfstate   # before --apply
anbase upgrade terraform --answer terraform.stateScope=shared,prd:environment --apply
bash infra/terraform/bin/tf -chdir=infra/terraform/bootstrap apply                     # the bucket and its keys
bash infra/terraform/bin/write-token-keys
bash infra/terraform/bin/tf -chdir=infra/terraform/envs/prd init -reconfigure
bash infra/terraform/bin/tf -chdir=infra/terraform/envs/prd state push prd.tfstate
```

Then delete `prd/terraform.tfstate` from the shared bucket, and delete the
local `prd.tfstate` (it holds secrets). In CI, re-run `setup-ci` so the
workflows get the `R2_STATE_PRD_*` secrets.

An environment's own bucket leaves bootstrap's config when `stateScope` goes
back to `shared`, the environment is dropped, or `stateBackend` changes.
Bootstrap then keeps a `removed { from = cloudflare_r2_bucket.tfstate_<env> }`
block with `destroy = false`, so its next apply stops managing the bucket and
leaves it, and the state in it, in place; the bucket's keys are destroyed
with the tokens. `anbase add` and `remove` record the environment in
`terraform.retainedState`; `anbase upgrade` refuses until the same command
passes it:

```text
terraform: this upgrade takes the state bucket of prd out of bootstrap, whose next apply would destroy it with the state in it. Pass --answer terraform.retainedState=prd in the same run: ...
```

Move that root's state first, and drop the entry once bootstrap's apply has
run (`anbase upgrade terraform --answer terraform.retainedState= --apply`).

## The scripts

| Script | Does | Reads |
|---|---|---|
| `bin/tf <terraform args>` | exports `TF_VAR_cloudflare_account_id` and each `TF_VAR_cloudflare_<job>_token` the root declares (the root token for bootstrap; a root's own `CLOUDFLARE_<JOB>_<ENV>_API_TOKEN` before the job's shared one), `NEON_API_KEY`, and for R2 state `AWS_ENDPOINT_URL_S3` and the state keys (a root with its own bucket reads `R2_STATE_<ENV>_RW_*`); then runs `terraformBinary`. It tells the root's environment from the `-chdir` directory. Exits `tf: missing: <file>` when a declared token's file is absent. Only the adapters in use contribute: `edge=none` with local state loads no Cloudflare credential | `<keysPrefix>KEYS_DIR`, `<keysPrefix>CLOUDFLARE_API_TOKEN_FILE` (one token file for every token variable, e.g. the plan token in CI) |
| `bin/write-token-keys` | writes each issued token to `.<keysPrefix>CLOUDFLARE_<JOB>_API_TOKEN` (`deploy:dev` is `DEPLOY_DEV`) and the R2 state keys to `.<keysPrefix>R2_STATE_*` (read-write) and `.<keysPrefix>R2_STATE_RO_*` (read-only), and an environment's own to `.<keysPrefix>R2_STATE_<ENV>_RW_*` and `.<keysPrefix>R2_STATE_<ENV>_RO_*`, mode 600, from bootstrap's outputs | bootstrap's local state |
| `bin/ci-keys NAME...` | writes each named env var to `.<keysPrefix><NAME>`, mode 600; fails on an empty one | `<keysPrefix>KEYS_DIR` (required) |
| `bin/sync-answers` | see "Feeding the outputs back" | every root's outputs |

No script prints a secret. In CI (secret names must not start with
`GITHUB_`):

```yaml
- run: bash infra/terraform/bin/ci-keys CLOUDFLARE_ACCOUNT_ID CLOUDFLARE_PLAN_API_TOKEN R2_STATE_ACCESS_KEY_ID R2_STATE_SECRET_ACCESS_KEY NEON_API_KEY
  env:
    APP_KEYS_DIR: ${{ runner.temp }}/keys
    CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
    CLOUDFLARE_PLAN_API_TOKEN: ${{ secrets.CLOUDFLARE_PLAN_API_TOKEN }}
    R2_STATE_ACCESS_KEY_ID: ${{ secrets.R2_STATE_RO_ACCESS_KEY_ID }}
    R2_STATE_SECRET_ACCESS_KEY: ${{ secrets.R2_STATE_RO_SECRET_ACCESS_KEY }}
    NEON_API_KEY: ${{ secrets.NEON_API_KEY }}
- run: bash infra/terraform/bin/tf -chdir=infra/terraform/envs/dev plan -lock=false
  env:
    APP_KEYS_DIR: ${{ runner.temp }}/keys
    APP_CLOUDFLARE_API_TOKEN_FILE: ${{ runner.temp }}/keys/.APP_CLOUDFLARE_PLAN_API_TOKEN
```

The read-only state keys cannot write the lock file, hence `-lock=false` for
plans; applies use the read-write keys.

## Gotchas

- **Neon roles made through Neon's API, Console or `neon_role` join
  `neon_superuser`** (`BYPASSRLS`), which ignores the app role's grants. The
  tree creates the app role through SQL with the `postgresql` provider for
  that reason; do not replace it with `neon_role`.
- **Migrate as the owner, always the same role.** `owner_database_url` is the
  owner; the grants' default privileges belong to whoever ran them.
- **Hyperdrive without an app role connects as the owner**, which can change
  the schema. Set `db.appRole` (or `terraform.appRole`).
- **The `r2` token is account-wide.** Cloudflare's `Workers R2 Storage`
  groups read and write objects in every bucket of the account, the state
  bucket included, and the state holds the Neon owner password and the app
  role's. Guard the `r2` token like the read-write state key, and give an
  app a bucket-scoped key instead (see "An S3 key for one bucket").
- **By default one token per job and one read-write state key serve every
  root**: a leaked state key reads production's state (the Neon owner
  password included) as well as dev's. `stateScope=<env>:environment` gives a
  root a bucket and keys of its own. `<job>:<env>` in `tokens` gives a root
  its own resource token, which can be revoked or rotated alone; Cloudflare's
  `Workers Scripts`, `Hyperdrive` and `Workers R2 Storage` groups are
  account-wide, so it reaches the same resources as the shared one.
- **A Worker environment with no root is not created**: `terraform: the
  backend Worker's stg environment has no Terraform root, so nothing creates
  <name>-stg; add stg to terraform.environments.`; `bin/sync-answers` then
  cannot give that environment an id and the upgrade fails. A Workers module
  with no environments needs `topLevelEnvironment`.
- **Workers Logs must match wrangler.jsonc**, or every plan after a deploy
  shows a diff (a deploy with no `observability` key sends `enabled: false`).
  The shells follow the Workers modules' `observability` and
  `observabilitySampling` answers; change those, not the shells.
- **`postgresVersion`, `neonOrgId`, the neon region, the branch and the
  database name force a new Neon project**, which drops the data (the
  project name does not: it is renamed in place);
  `preventDestroy` makes the plan fail instead. Turn it off only on purpose.
- **`terraform.release` deletes.** A released `neon` part destroys the Neon
  project with its data, and an environment with `preventDestroy` false
  destroys any part that leaves it. The default (guarded) keeps the resources
  and only stops managing them.
- **After changing `preventDestroy` for an environment, run `init` there**:
  the root now sources `modules/<x>-destroyable` (or back), and terraform
  refuses to plan until it installs the module. `anbase upgrade` prints the
  command (`terraform: preventDestroy changed for dev, so
  infra/terraform/envs/dev now sources the other copy of its guarded modules;
  run bash infra/terraform/bin/tf -chdir=infra/terraform/envs/dev init before
  its next plan.`), and `anbase add --force` warns it.
- **Turning `preventDestroy` off never destroys a kept part by the way.** A
  part in `retained` that the next apply only lets go of would be destroyed
  once its environment loses the guard, so `anbase upgrade` and `anbase add`
  refuse, naming the `release` entries to pass in the same command if the
  destroy is meant:
  `terraform: turning preventDestroy off makes the next apply destroy module.hyperdrive (prd:hyperdrive), which terraform.retained keeps only to let go of. To destroy them, pass --answer terraform.release=prd:hyperdrive in the same command; ...`
- **Hyperdrive writes Neon's port, 5432.** An existing config planned
  `port: 5432 -> null` on every run, since the provider stores the port and
  the config left it out; `anbase upgrade` adds `port = 5432`, after which
  the plan is a no-op.
- **Bootstrap's state is local and holds token secrets.** Back it up; a lost
  one means reissuing every token (import the tokens and rotate them).
- **The root token is used by bootstrap only.** No issued token can manage
  tokens, so none can widen its own scope.

## Don't hand-roll this

Never hand-write the state backend, the token split, the Neon/role/Hyperdrive
chain or the Worker shells in a project, and never edit the generated
files to change a name, region, provider or version: each is an answer.
Change the answer with `anbase upgrade terraform --answer ... --apply`, and
file a request against anbase when something you need is not one.
