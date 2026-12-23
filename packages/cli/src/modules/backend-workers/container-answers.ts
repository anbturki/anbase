import type { AnswerSpec } from "../../answers";
import { BACKEND_DIR } from "../paths";
import {
  CONTAINER_JOBS_MODULE,
  DOCKERFILE,
  JOB_SCRIPT,
} from "./container-names";
import {
  ALLOWED_HOSTS_FORMAT,
  ALLOWED_HOSTS_PATTERN,
  BUILD_CONTEXT_OPTION,
  CONTAINER_DEFAULTS,
  CONTAINERS_DIR_FORMAT,
  CONTAINERS_DIR_PATTERN,
  CONTAINERS_FORMAT,
  CONTAINERS_PATTERN,
  DONE_EVENT_FORMAT,
  DONE_EVENT_PATTERN,
  ENV_PREFIX_FORMAT,
  ENV_PREFIX_PATTERN,
  IMAGE_OPTION,
  INSTANCE_TYPE_OPTION,
  INTERNET_OPTION,
  MAX_INSTANCES_OPTION,
  REPORT_HOST_FORMAT,
  REPORT_HOST_PATTERN,
  SLEEP_AFTER_OPTION,
} from "./containers";

const D = CONTAINER_DEFAULTS;

export const CONTAINER_ANSWER_SPECS: Readonly<Record<string, AnswerSpec>> = {
  containers: {
    kind: "text",
    pattern: CONTAINERS_PATTERN,
    format: CONTAINERS_FORMAT,
    description: `Cloudflare Containers: durableObjects bindings whose class is a Container (SQLite storage, no route). Each gets a containers entry at the top level and in every environment, a class file seeded on @cloudflare/containers, a typed run<Class>Job helper in ${CONTAINER_JOBS_MODULE} that starts one container per job and waits for its report through step.waitForEvent, and the outbound handler that turns the report into sendEvent on the Workflow; needs a workflows entry (default: none).`,
    default: D.containers,
  },
  containerImages: {
    kind: "text",
    pattern: IMAGE_OPTION.pattern,
    format: IMAGE_OPTION.format,
    description: `Each container's image: a Dockerfile path relative to ${BACKEND_DIR}, a directory holding one, or an image reference. Empty uses ./<containersDir>/<class-name>/${DOCKERFILE}, which anbase seeds once with a Bun ${JOB_SCRIPT} (default: empty).`,
    default: D.containerImages,
  },
  containerBuildContexts: {
    kind: "text",
    pattern: BUILD_CONTEXT_OPTION.pattern,
    format: BUILD_CONTEXT_OPTION.format,
    description: `Each container's image_build_context, a directory relative to ${BACKEND_DIR} the image build sees, for a Dockerfile that copies more than its own directory (a workspace package, the lockfile). Empty leaves it to wrangler: the Dockerfile's directory (default: empty).`,
    default: D.containerBuildContexts,
  },
  containerInstanceTypes: {
    kind: "text",
    pattern: INSTANCE_TYPE_OPTION.pattern,
    format: INSTANCE_TYPE_OPTION.format,
    description: `Each container's instance type, from lite (1/16 vCPU, 256 MiB) to standard-4 (4 vCPU, 12 GiB) (default: ${D.containerInstanceTypes}).`,
    default: D.containerInstanceTypes,
  },
  containerMaxInstances: {
    kind: "text",
    pattern: MAX_INSTANCES_OPTION.pattern,
    format: MAX_INSTANCES_OPTION.format,
    description: `The most instances of each container wrangler lets run at once, its max_instances (default: ${D.containerMaxInstances}).`,
    default: D.containerMaxInstances,
  },
  containerSleepAfter: {
    kind: "text",
    pattern: SLEEP_AFTER_OPTION.pattern,
    format: SLEEP_AFTER_OPTION.format,
    description: `How long a container runs without a request before it is stopped. A job container gets no requests, so this caps the job's run time: set it above the longest job (default: ${D.containerSleepAfter}).`,
    default: D.containerSleepAfter,
  },
  containerInternet: {
    kind: "text",
    pattern: INTERNET_OPTION.pattern,
    format: INTERNET_OPTION.format,
    description: `Whether each container may reach the internet; false allows only the report host and containerAllowedHosts (default: ${D.containerInternet}).`,
    default: D.containerInternet,
  },
  containerAllowedHosts: {
    kind: "text",
    pattern: ALLOWED_HOSTS_PATTERN,
    format: ALLOWED_HOSTS_FORMAT,
    description:
      "Hosts a container may reach: a bare host for every container, <BINDING>:<host> for one; once a container lists any, every other host is refused, even with containerInternet true (default: empty, no allowlist).",
    default: D.containerAllowedHosts,
  },
  containerReportHost: {
    kind: "text",
    pattern: REPORT_HOST_PATTERN,
    format: REPORT_HOST_FORMAT,
    description: `The host a job container POSTs its report to over http; the class's outbound handler answers it inside the Worker, so it never leaves Cloudflare (default: ${D.containerReportHost}).`,
    default: D.containerReportHost,
  },
  containerDoneEvent: {
    kind: "text",
    pattern: DONE_EVENT_PATTERN,
    format: DONE_EVENT_FORMAT,
    description: `The Workflow event a report is sent as, <event>-<job id>; keep it distinct from your own events (default: ${D.containerDoneEvent}).`,
    default: D.containerDoneEvent,
  },
  containerEnvPrefix: {
    kind: "text",
    pattern: ENV_PREFIX_PATTERN,
    format: ENV_PREFIX_FORMAT,
    description: `The prefix of the variables a job container starts with: <prefix>RUN_ID, <prefix>ID, <prefix>WORKFLOW and <prefix>REPORT_URL (default: ${D.containerEnvPrefix}).`,
    default: D.containerEnvPrefix,
  },
  containersDir: {
    kind: "text",
    pattern: CONTAINERS_DIR_PATTERN,
    format: CONTAINERS_DIR_FORMAT,
    description: `The directory under ${BACKEND_DIR} the default Dockerfiles are seeded in, one <class-name>/ per container (default: ${D.containersDir}).`,
    default: D.containersDir,
  },
};
