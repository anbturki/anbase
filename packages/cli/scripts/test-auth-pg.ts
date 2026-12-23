// Runs the auth module's real-Postgres suite, which `bun test` skips without a
// database: refuses to start without one, so a run can never pass by skipping.
const URL_ENV = "AUTH_TEST_DATABASE_URL";
const SUITE = "packages/cli/tests/auth-adoption-postgres.test.ts";

// biome-ignore lint/suspicious/noUndeclaredEnvVars: a repo script run by hand or in CI, outside turbo.
const url = process.env.AUTH_TEST_DATABASE_URL ?? "";
if (url === "") {
  process.stderr.write(
    `${URL_ENV} is not set: point it at a Postgres the suite may create and drop a schema in, e.g. ${URL_ENV}=postgres://postgres@127.0.0.1:5432/postgres bun run test:auth-pg\n`,
  );
  process.exit(1);
}

const run = Bun.spawn(["bun", "test", "--isolate", SUITE], {
  stdio: ["inherit", "inherit", "inherit"],
});
process.exit(await run.exited);
