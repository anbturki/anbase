import { BETTER_AUTH_URL_ENV, WEB_APP_URL_ENV } from "../paths";
import {
  type ModuleTaskEnv,
  type TaskEnvVar,
  TURBO_TASK,
  type TurboTask,
} from "../turborepo/contributions";
import { resolveOrganizations } from "./answers";
import { usesSameOriginApiProxy } from "./client-proxy";
import {
  BETTER_AUTH_SECRET_ENV,
  GOOGLE_CLIENT_ID_ENV,
  GOOGLE_CLIENT_SECRET_ENV,
} from "./env";
import { AUTH_METHOD, enabledMethods } from "./methods";

function webAppUrlTasks(proxied: boolean, invites: boolean): TurboTask[] {
  if (proxied) return [TURBO_TASK.build, TURBO_TASK.test];
  if (invites) return [TURBO_TASK.test];
  return [];
}

// The server variables reach tests that load the backend's auth config.
// WEB_APP_URL is written once the client proxies /api, and then the client's
// SSR auth client reads it during `next build` too; organization invitations
// read it on the backend alone.
export const authTaskEnv: ModuleTaskEnv = (answers, ctx) => {
  const google = enabledMethods(answers).has(AUTH_METHOD.google);
  const proxied = usesSameOriginApiProxy(ctx);
  const invites = resolveOrganizations(answers)?.invitations === true;
  const test = [TURBO_TASK.test];
  const webAppUrl = webAppUrlTasks(proxied, invites);
  const vars: TaskEnvVar[] = [
    { name: BETTER_AUTH_URL_ENV, tasks: test, credential: false },
  ];
  if (webAppUrl.length) {
    vars.push({ name: WEB_APP_URL_ENV, tasks: webAppUrl, credential: false });
  }
  vars.push({ name: BETTER_AUTH_SECRET_ENV, tasks: test, credential: true });
  if (google) {
    vars.push(
      { name: GOOGLE_CLIENT_ID_ENV, tasks: test, credential: false },
      { name: GOOGLE_CLIENT_SECRET_ENV, tasks: test, credential: true },
    );
  }
  return vars;
};
