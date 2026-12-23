import { describe, expect, test } from "bun:test";
import { createLogger, REQUEST_ID_HEADER } from "@anbase/logger";
import { Elysia, t, ValidationError } from "elysia";
import {
  DEFAULT_VALIDATION_STATUS,
  errorPlugin,
  requestIdPlugin,
  VALIDATION_STATUS_KEYS,
} from "../src/index";

type Body = {
  code: string;
  message: string;
  requestId: string;
  issues?: { path: string; message: string }[];
};

type LoggedLine = {
  msg?: string;
  requestId?: string;
  validationType?: string;
  issues?: { path: string; message: string }[];
};

const REQUEST_ID = "validation-request-id";
const LEAKED_VALUE = 424242;

function capturingLogger() {
  const lines: LoggedLine[] = [];
  const logger = createLogger({
    name: "t",
    destination: {
      write: (chunk: string) => lines.push(JSON.parse(chunk) as LoggedLine),
    },
  });
  return { logger, lines };
}

function buildApp(
  logger: ReturnType<typeof createLogger>,
  options: Parameters<typeof errorPlugin>[1] = {},
  aot = true,
) {
  return new Elysia({ aot })
    .use(requestIdPlugin)
    .use(errorPlugin(logger, options))
    .post("/body", ({ body }) => body, {
      body: t.Object({ name: t.String() }),
    })
    .get("/query", ({ query }) => query, {
      query: t.Object({ page: t.Numeric() }),
    })
    .get("/params/:id", ({ params }) => params, {
      params: t.Object({ id: t.Numeric() }),
    })
    .get("/headers", () => "ok", {
      headers: t.Object({ "x-client": t.String() }),
    })
    .get("/cookie", () => "ok", {
      cookie: t.Cookie({ session: t.String() }),
    })
    .get("/response", () => ({ internalShape: 1 }) as never, {
      response: t.Object({ good: t.String() }),
    })
    .get("/secret", () => ({ token: LEAKED_VALUE }) as never, {
      response: t.Object({ token: t.String() }),
    });
}

function send(
  app: ReturnType<typeof buildApp>,
  path: string,
  init?: RequestInit,
) {
  const headers = new Headers(init?.headers);
  headers.set(REQUEST_ID_HEADER, REQUEST_ID);
  return app.handle(
    new Request(`http://localhost${path}`, { ...init, headers }),
  );
}

const REQUEST_FAILURES = [
  {
    type: "body",
    path: "/body",
    init: {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    },
  },
  { type: "query", path: "/query?page=abc" },
  { type: "params", path: "/params/abc" },
  { type: "headers", path: "/headers" },
  { type: "cookie", path: "/cookie" },
] as const;

describe("errorPlugin validation status", () => {
  for (const aot of [true, false]) {
    for (const failure of REQUEST_FAILURES) {
      test(`a ${failure.type} failure stays 422 with issues (aot: ${aot})`, async () => {
        const { logger, lines } = capturingLogger();
        const app = buildApp(logger, {}, aot);
        const response = await send(
          app,
          failure.path,
          "init" in failure ? failure.init : undefined,
        );
        const body = (await response.json()) as Body;

        expect(response.status).toBe(422);
        expect(body.code).toBe("unprocessable");
        expect(body.issues?.length).toBeGreaterThan(0);
        expect(lines).toHaveLength(0);
      });
    }

    test(`a response-schema failure is a 500 with the generic body, issues only in the log (aot: ${aot})`, async () => {
      const { logger, lines } = capturingLogger();
      const app = buildApp(logger, {}, aot);
      const response = await send(app, "/response");
      const text = await response.text();
      const body = JSON.parse(text) as Body;

      expect(response.status).toBe(500);
      expect(body.code).toBe("internal");
      expect(body.message).toBe("Something went wrong.");
      expect(body.requestId).toBe(REQUEST_ID);
      expect(body.issues).toBeUndefined();
      expect(text).not.toContain("good");
      expect(text).not.toContain("internalShape");

      expect(lines).toHaveLength(1);
      expect(lines[0]?.requestId).toBe(REQUEST_ID);
      expect(lines[0]?.validationType).toBe("response");
      expect(
        lines[0]?.issues?.some((issue) => issue.path.includes("good")),
      ).toBe(true);
    });
  }

  test("an override changes the status of one type and leaves the rest at their default", async () => {
    const { logger } = capturingLogger();
    const app = buildApp(logger, { validationStatus: { body: 400 } });

    const bodyResponse = await send(app, "/body", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    const body = (await bodyResponse.json()) as Body;
    expect(bodyResponse.status).toBe(400);
    expect(body.code).toBe("bad_request");
    expect(body.issues?.length).toBeGreaterThan(0);

    const queryResponse = await send(app, "/query?page=abc");
    const queryBody = (await queryResponse.json()) as Body;
    expect(queryResponse.status).toBe(422);
    expect(queryBody.code).toBe("unprocessable");
  });

  test("an override to a status no error code owns keeps the unprocessable code", async () => {
    const { logger } = capturingLogger();
    const app = buildApp(logger, { validationStatus: { query: 418 } });

    const response = await send(app, "/query?page=abc");
    const body = (await response.json()) as Body;

    expect(response.status).toBe(418);
    expect(body.code).toBe("unprocessable");
    expect(body.issues?.length).toBeGreaterThan(0);
  });

  for (const aot of [true, false]) {
    test(`the logged issues of a response failure never carry the returned value (aot: ${aot})`, async () => {
      const { logger, lines } = capturingLogger();
      const app = buildApp(logger, {}, aot);

      const response = await send(app, "/secret");
      const text = await response.text();

      expect(response.status).toBe(500);
      expect(text).not.toContain(String(LEAKED_VALUE));
      expect(lines).toHaveLength(1);
      expect(lines[0]?.issues?.length).toBeGreaterThan(0);
      expect(JSON.stringify(lines[0])).not.toContain(String(LEAKED_VALUE));
    });
  }

  test("an override to a server status hides the issues and logs them", async () => {
    const { logger, lines } = capturingLogger();
    const app = buildApp(logger, { validationStatus: { query: 503 } });

    const response = await send(app, "/query?page=abc");
    const body = (await response.json()) as Body;

    expect(response.status).toBe(503);
    expect(body.code).toBe("internal");
    expect(body.issues).toBeUndefined();
    expect(lines[0]?.validationType).toBe("query");
    expect(lines[0]?.requestId).toBe(REQUEST_ID);
  });

  test("an override can report a response failure as a client error", async () => {
    const { logger } = capturingLogger();
    const app = buildApp(logger, { validationStatus: { response: 422 } });

    const response = await send(app, "/response");
    const body = (await response.json()) as Body;

    expect(response.status).toBe(422);
    expect(body.issues?.length).toBeGreaterThan(0);
  });

  test("an out-of-range override is rejected when the plugin is built", () => {
    const { logger } = capturingLogger();
    expect(() =>
      errorPlugin(logger, { validationStatus: { body: 200 } }),
    ).toThrow(
      "validationStatus.body must be an integer HTTP error status from 400 to 599, got 200.",
    );
    expect(() =>
      errorPlugin(logger, { validationStatus: { body: 422.5 } }),
    ).toThrow(RangeError);
  });

  test("a validation type the table does not know fails closed as a 500", async () => {
    const { logger, lines } = capturingLogger();
    const app = new Elysia()
      .use(requestIdPlugin)
      .use(errorPlugin(logger))
      .get("/future", () => {
        throw new ValidationError("future-type", t.String(), 1);
      });

    const response = await app.handle(new Request("http://localhost/future"));
    const body = (await response.json()) as Body;

    expect(response.status).toBe(500);
    expect(body.issues).toBeUndefined();
    expect(lines[0]?.validationType).toBe("future-type");
  });

  test("the unmapped fallback is overridable", async () => {
    const { logger } = capturingLogger();
    const app = new Elysia()
      .use(requestIdPlugin)
      .use(errorPlugin(logger, { validationStatus: { unmapped: 400 } }))
      .get("/future", () => {
        throw new ValidationError("future-type", t.String(), 1);
      });

    const response = await app.handle(new Request("http://localhost/future"));
    const body = (await response.json()) as Body;

    expect(response.status).toBe(400);
    expect(body.code).toBe("bad_request");
  });

  test("the default table maps every validation type and the fallback", () => {
    expect(Object.keys(DEFAULT_VALIDATION_STATUS).sort()).toEqual(
      [...VALIDATION_STATUS_KEYS].sort(),
    );
    expect(DEFAULT_VALIDATION_STATUS.unmapped).toBe(500);
    expect(DEFAULT_VALIDATION_STATUS.response).toBe(500);
    expect(DEFAULT_VALIDATION_STATUS.body).toBe(422);
  });
});
