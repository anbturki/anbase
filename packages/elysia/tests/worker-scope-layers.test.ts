import { describe, expect, test } from "bun:test";
import {
  composeWorkerScopes,
  createElysiaApp,
  runInWorkerScope,
  type WorkerScopeLayer,
  workerEnv,
} from "../src/index";

type Env = { TAG: string };

function recordingLayer(name: string, order: string[]): WorkerScopeLayer {
  return async (next) => {
    order.push(`${name}:in:${workerEnv<Env>().TAG}`);
    const result = await next();
    order.push(`${name}:out`);
    return result;
  };
}

describe("composeWorkerScopes", () => {
  test("wraps work that is not a request, first layer outermost, with the result passed through", async () => {
    const order: string[] = [];
    const scope = composeWorkerScopes(
      recordingLayer("outer", order),
      recordingLayer("inner", order),
    );

    const result = await runInWorkerScope(
      { env: { TAG: "run" }, ctx: undefined },
      () =>
        scope(async () => {
          order.push("work");
          return 42;
        }),
    );

    expect(result).toBe(42);
    expect(order).toEqual([
      "outer:in:run",
      "inner:in:run",
      "work",
      "inner:out",
      "outer:out",
    ]);
  });

  test("the same layers serve as a Worker app's around", async () => {
    const order: string[] = [];
    const worker = createElysiaApp(
      "cloudflare-worker",
      (app) => app.get("/ping", () => "pong"),
      { around: composeWorkerScopes(recordingLayer("only", order)) },
    );

    const response = await worker.fetch(new Request("http://localhost/ping"), {
      TAG: "request",
    });

    expect(await response.text()).toBe("pong");
    expect(order).toEqual(["only:in:request", "only:out"]);
  });

  test("with no layers it just runs the work", async () => {
    expect(await composeWorkerScopes()(async () => "done")).toBe("done");
  });
});
