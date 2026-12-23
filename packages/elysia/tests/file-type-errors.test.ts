import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { createLogger } from "@anbase/logger";
import { Elysia, InvalidFileType, t } from "elysia";
import { errorPlugin, requestIdPlugin } from "../src/index";
import { fileTypeIssues } from "../src/validation-response";
import { resolveValidationStatusTable } from "../src/validation-status";

type Body = {
  code: string;
  issues?: { path: string; message: string }[];
};

const logger = createLogger({ name: "t", level: "silent" });

function buildApp(options: Parameters<typeof errorPlugin>[1] = {}) {
  return new Elysia()
    .use(requestIdPlugin)
    .use(errorPlugin(logger, options))
    .post("/avatar", ({ body }) => body.avatar.size, {
      body: t.Object({ avatar: t.File({ type: "image/png" }) }),
    });
}

const BOUNDARY = "anbase-test-boundary";

// Written by hand: the test preload swaps FormData, File and Blob for
// happy-dom's, which Elysia's t.File does not accept as a file.
function upload(): Request {
  const body = [
    `--${BOUNDARY}`,
    'Content-Disposition: form-data; name="avatar"; filename="notes.png"',
    "Content-Type: image/png",
    "",
    "not a png",
    `--${BOUNDARY}--`,
    "",
  ].join("\r\n");
  return new Request("http://localhost/avatar", {
    method: "POST",
    headers: { "content-type": `multipart/form-data; boundary=${BOUNDARY}` },
    body,
  });
}

// t.File checks `value instanceof Blob` against the global, which the
// preload made happy-dom's; Bun's own Blob is what a parsed body holds.
const preloadBlob = globalThis.Blob;

function isBlobClass(value: unknown): value is typeof Blob {
  return typeof value === "function";
}

beforeAll(async () => {
  const nativeBlob = (await new Response("").blob()).constructor;
  if (!isBlobClass(nativeBlob)) throw new Error("no native Blob");
  globalThis.Blob = nativeBlob;
});

afterAll(() => {
  globalThis.Blob = preloadBlob;
});

describe("errorPlugin and a t.File type mismatch", () => {
  test("answers 422 with an issue naming the field, not a 500", async () => {
    spyOn(console, "warn").mockImplementation(() => {});
    const response = await buildApp().handle(upload());
    const body = (await response.json()) as Body;

    expect(response.status).toBe(422);
    expect(body.code).toBe("unprocessable");
    expect(body.issues).toEqual([
      { path: "/avatar", message: "Expected a file of type image/png" },
    ]);
  });

  test("follows the body status the caller sets", async () => {
    spyOn(console, "warn").mockImplementation(() => {});
    const app = buildApp({ validationStatus: { body: 400 } });
    const response = await app.handle(upload());
    const body = (await response.json()) as Body;

    expect(response.status).toBe(400);
    expect(body.code).toBe("bad_request");
  });

  test("fileType sets its own status while body shape failures keep theirs", async () => {
    spyOn(console, "warn").mockImplementation(() => {});
    const app = buildApp({ validationStatus: { fileType: 415, body: 400 } });
    const response = await app.handle(upload());
    const body = (await response.json()) as Body;

    expect(response.status).toBe(415);
    expect(body.code).toBe("unsupported_media_type");
    expect(resolveValidationStatusTable({ fileType: 415 }).body).toBe(422);
  });

  test("never echoes a property that is not a body key, such as a file name", () => {
    const error = new InvalidFileType("holiday.exe", ["image/png", "image/*"]);
    expect(fileTypeIssues(error)).toEqual([
      { path: "", message: "Expected a file of type image/png, image/*" },
    ]);
  });
});
