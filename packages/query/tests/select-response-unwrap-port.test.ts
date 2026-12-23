import { describe, expect, test } from "bun:test";
import { ApiError } from "../src/response-unwrap-port";
import { createResponseUnwrapPort } from "../src/select-response-unwrap-port";

describe("createResponseUnwrapPort", () => {
  test("selects the eden-treaty adapter", () => {
    const port = createResponseUnwrapPort("eden-treaty");

    expect(
      port.unwrap<{ ok: boolean }>({ data: { ok: true }, error: null }),
    ).toEqual({ ok: true });

    expect(() =>
      port.unwrap({ data: null, error: { status: 400, value: "bad" } }),
    ).toThrow(ApiError);
  });

  test("selects the passthrough adapter", () => {
    const port = createResponseUnwrapPort("passthrough");

    expect(port.unwrap<{ ok: boolean }>({ ok: true })).toEqual({ ok: true });
  });
});
