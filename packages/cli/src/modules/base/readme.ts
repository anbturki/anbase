import type { Ctx } from "@anbase/scaffold";
import type { BuiltInModuleId } from "../../module-ids";
import { getPreset } from "../../presets";
import { BETTER_AUTH_SECRET_ENV } from "../auth/env";
import { DEFAULT_HEALTH_PATH } from "../backend/health-path";
import {
  DB_DIR,
  DB_GENERATE_SCRIPT,
  DB_MIGRATE_SCRIPT,
  SETUP_SCRIPT,
} from "../paths";
import { answeredHost, type BaseAnswers, resolvePorts } from "../ports";

const OTHER_PORTS =
  "If one of the ports is taken, create the project again with `--answer base.portBlock=4300`, or the start of any other free block.";

type Has = (id: BuiltInModuleId) => boolean;

interface Step {
  readonly title: string;
  readonly commands: readonly string[];
}

const COPY_ENV = "cp .env.example .env";

// sed rather than an edit by hand: one line that works the same on macOS and Linux.
const COPY_ENV_WITH_SECRET = `sed "s/^${BETTER_AUTH_SECRET_ENV}=.*/${BETTER_AUTH_SECRET_ENV}=$(openssl rand -hex 32)/" .env.example > .env`;

function dbScript(script: string): string {
  return `bun run --cwd ${DB_DIR} ${script}`;
}

function envStep(has: Has): Step {
  if (!has("auth")) return { title: "Create `.env`", commands: [COPY_ENV] };
  return {
    title: `Create \`.env\` with a generated \`${BETTER_AUTH_SECRET_ENV}\``,
    commands: [COPY_ENV_WITH_SECRET],
  };
}

function steps(has: Has): Step[] {
  const found: Step[] = [
    { title: "Install dependencies", commands: ["bun install"] },
  ];
  if (has("anbase")) {
    found.push({ title: "Set it up", commands: [`bun run ${SETUP_SCRIPT}`] });
  }
  found.push({ title: "Check the project", commands: ["bun run check"] });
  if (has("turborepo")) {
    found.push({ title: "Start it", commands: ["bun run dev"] });
  }
  return found;
}

/** What the setup command does, for doing it without the command. */
function manualSteps(has: Has): Step[] {
  const found: Step[] = [];
  if (has("backend")) found.push(envStep(has));
  if (has("db") && has("compose")) {
    found.push({
      title: "Start Postgres",
      commands: ["docker compose up -d --wait postgres"],
    });
  }
  if (has("auth")) {
    found.push({
      title: "Create the tables",
      commands: [dbScript(DB_GENERATE_SCRIPT), dbScript(DB_MIGRATE_SCRIPT)],
    });
  }
  return found;
}

function manualSetup(has: Has): string[] {
  const found = manualSteps(has);
  if (!found.length) return [];
  return [
    "## Setup by hand",
    `\`bun run ${SETUP_SCRIPT}\` keeps every value \`.env\` already has, asks for the optional ones and is safe to run again. The same steps without it:`,
    ...found.map(stepSource),
  ];
}

function stepSource(step: Step, index: number): string {
  return `${index + 1}. ${step.title}:

   \`\`\`sh
   ${step.commands.join("\n   ")}
   \`\`\``;
}

function addresses(answers: BaseAnswers, has: Has): string[] {
  const host = answeredHost(answers);
  const ports = resolvePorts(answers);
  const lines: string[] = [];
  if (has("client")) lines.push(`- Web app: http://${host}:${ports.web}`);
  if (has("backend")) {
    lines.push(
      `- API: http://${host}:${ports.api} (health check on \`${DEFAULT_HEALTH_PATH}\` by default)`,
    );
  }
  return lines;
}

function requirements(has: Has): string {
  const bun = "[Bun](https://bun.com) 1.4 or later";
  if (!has("compose")) return `You need ${bun}.`;
  return `You need ${bun} and [Docker](https://docs.docker.com/get-started/get-docker/), which runs Postgres.`;
}

/**
 * The README of a new project. It follows the recorded preset, since base is
 * applied before the modules the steps are about.
 */
export function readme(ctx: Ctx, answers: BaseAnswers): string {
  const modules = getPreset(ctx.preset)?.modules ?? [];
  const has: Has = (id) => modules.includes(id);
  const sections = [
    `# ${ctx.appName}`,
    "## Getting started",
    requirements(has),
    ...steps(has).map(stepSource),
  ];
  const running = addresses(answers, has);
  if (running.length) {
    sections.push("It then answers on:", running.join("\n"), OTHER_PORTS);
  }
  if (has("db") && !has("auth")) {
    sections.push(
      `After adding a table in \`${DB_DIR}/src/schemas\`, run \`${dbScript(DB_GENERATE_SCRIPT)}\`, then \`${dbScript(DB_MIGRATE_SCRIPT)}\`.`,
    );
  }
  sections.push(...manualSetup(has));
  sections.push(
    "See `.anbase/manifest.json` for the list of installed modules.",
  );
  return `${sections.join("\n\n")}\n`;
}
