import { REPORT_HANDLERS_EXPORT } from "./container-names";

// The report's checks run in the Worker, on a body the container wrote: the
// container may only report for the run, Workflow and job it was started for,
// and the body is read only up to the event payload limit.
export const REPORT_SOURCE = `// Workflows' event payload limit (developers.cloudflare.com/workflows/reference/limits/).
const REPORT_MAX_BYTES = 1_048_576;

const REPORT_STATUS = {
  accepted: 204,
  badRequest: 400,
  forbidden: 403,
  notAllowed: 405,
  notRunning: 409,
  tooLarge: 413,
  notDelivered: 502,
} as const;

// The instance states that take no more events (Cloudflare's InstanceStatus).
const ENDED_STATUSES: readonly string[] = ["complete", "errored", "terminated"];

const CONTENT_LENGTH = /^\\d+$/;

interface ReportInstance {
  sendEvent(event: { type: string; payload: unknown }): Promise<void>;
  status(): Promise<{ status: string }>;
}

// Only what the handler reads, so wrangler's generated Env (which ContainerProxy
// passes as env) satisfies it however wrangler types each binding.
type ReportEnv = Readonly<
  Record<ContainerBinding, { idFromName(name: string): { toString(): string } }>
> &
  Readonly<Record<ContainerWorkflow, { get(id: string): Promise<ReportInstance> }>>;

interface ReportBody extends ContainerJobReport {
  readonly runId: string;
  readonly jobId: string;
  readonly workflow: ContainerWorkflow;
}

function isWorkflow(value: unknown): value is ContainerWorkflow {
  return CONTAINER_WORKFLOWS.some((workflow) => workflow === value);
}

function field(body: object, key: string): unknown {
  return Object.getOwnPropertyDescriptor(body, key)?.value;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function parseReport(text: string): ReportBody | undefined {
  const body = parseJson(text);
  if (typeof body !== "object" || body === null) return undefined;
  const runId = field(body, "runId");
  const jobId = field(body, "jobId");
  const workflow = field(body, "workflow");
  const ok = field(body, "ok");
  const error = field(body, "error");
  const hasIds = typeof runId === "string" && runId !== "" && typeof jobId === "string";
  const isOutcome = typeof ok === "boolean" && (error === undefined || typeof error === "string");
  if (!hasIds || !JOB_ID.test(jobId) || !isWorkflow(workflow) || !isOutcome) return undefined;
  return { runId, jobId, workflow, ok, output: field(body, "output"), error };
}

/** The body as text, or undefined once it passes REPORT_MAX_BYTES, whatever Content-Length said. */
async function readLimited(body: ReadableStream<Uint8Array> | null): Promise<string | undefined> {
  if (body === null) return "";
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > REPORT_MAX_BYTES) {
      await reader.cancel();
      return undefined;
    }
    text += decoder.decode(value, { stream: true });
  }
}

function answer(status: number): Response {
  return new Response(null, { status });
}

// Workflows refuses an event for an instance that ended; any other failure
// may pass on a retry, so the container is told which it was.
async function failedDelivery(
  workflow: { get(id: string): Promise<ReportInstance> },
  runId: string,
): Promise<number> {
  try {
    const { status } = await (await workflow.get(runId)).status();
    if (ENDED_STATUSES.includes(status)) return REPORT_STATUS.notRunning;
    return REPORT_STATUS.notDelivered;
  } catch {
    return REPORT_STATUS.notDelivered;
  }
}

async function deliver(env: ReportEnv, report: ReportBody): Promise<number> {
  const workflow = env[report.workflow];
  try {
    const instance = await workflow.get(report.runId);
    await instance.sendEvent({
      type: \`\${CONTAINER_DONE_EVENT}-\${report.jobId}\`,
      payload: { ok: report.ok, output: report.output, error: report.error },
    });
    return REPORT_STATUS.accepted;
  } catch {
    return failedDelivery(workflow, report.runId);
  }
}

async function receiveReport(
  binding: ContainerBinding,
  request: Request,
  env: ReportEnv,
  containerId: string,
): Promise<Response> {
  if (request.method !== "POST") return answer(REPORT_STATUS.notAllowed);
  const declared = request.headers.get("content-length");
  if (declared !== null && !CONTENT_LENGTH.test(declared)) {
    return answer(REPORT_STATUS.badRequest);
  }
  if (Number(declared) > REPORT_MAX_BYTES) return answer(REPORT_STATUS.tooLarge);
  const text = await readLimited(request.body);
  if (text === undefined) return answer(REPORT_STATUS.tooLarge);
  const report = parseReport(text);
  if (report === undefined) return answer(REPORT_STATUS.badRequest);
  const started = env[binding].idFromName(
    instanceName(report.workflow, report.runId, report.jobId),
  );
  if (started.toString() !== containerId) return answer(REPORT_STATUS.forbidden);
  return answer(await deliver(env, report));
}

/** The outbound handler a container class answers its report on: assign it to the class's outboundByHost. */
export function ${REPORT_HANDLERS_EXPORT}(
  binding: ContainerBinding,
): Record<string, OutboundHandler<ReportEnv>> {
  return {
    [CONTAINER_REPORT_HOST]: (request, env, ctx) =>
      receiveReport(binding, request, env, ctx.containerId),
  };
}
`;
