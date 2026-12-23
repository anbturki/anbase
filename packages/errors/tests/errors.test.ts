import { describe, expect, test } from "bun:test";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  MethodNotAllowedError,
  NotFoundError,
  NotImplementedError,
  PaymentRequiredError,
  ProviderFailureError,
  RateLimitedError,
  STATUS_FOR_CODE,
  statusFor,
  toErrorBody,
  UnauthenticatedError,
  UnprocessableError,
} from "../src/index";

describe("AppError subclasses", () => {
  test("carry the matching status for their code", () => {
    expect(new BadRequestError().status).toBe(STATUS_FOR_CODE.bad_request);
    expect(new UnauthenticatedError().status).toBe(
      STATUS_FOR_CODE.unauthenticated,
    );
    expect(new ForbiddenError().status).toBe(STATUS_FOR_CODE.forbidden);
    expect(new NotFoundError().status).toBe(STATUS_FOR_CODE.not_found);
    expect(new ConflictError().status).toBe(STATUS_FOR_CODE.conflict);
    expect(new ProviderFailureError().status).toBe(
      STATUS_FOR_CODE.provider_failure,
    );
    expect(new PaymentRequiredError().status).toBe(
      STATUS_FOR_CODE.payment_required,
    );
    expect(new MethodNotAllowedError().status).toBe(
      STATUS_FOR_CODE.method_not_allowed,
    );
    expect(new NotImplementedError().status).toBe(
      STATUS_FOR_CODE.not_implemented,
    );
  });

  test("default to a non-empty message", () => {
    expect(new NotFoundError().message.length).toBeGreaterThan(0);
  });

  test("accept a caller-supplied message", () => {
    expect(new NotFoundError("Invoice inv_1 not found").message).toBe(
      "Invoice inv_1 not found",
    );
  });

  test("name themselves after the concrete subclass", () => {
    expect(new ConflictError().name).toBe("ConflictError");
  });

  test("MethodNotAllowedError carries the allowed verb list", () => {
    expect(new MethodNotAllowedError(["GET", "POST"]).allowed).toEqual([
      "GET",
      "POST",
    ]);
    expect(new MethodNotAllowedError().allowed).toBeUndefined();
  });

  test("a caller-supplied detail is readable on any subclass", () => {
    const error = new ForbiddenError("You cannot grant that permission.", {
      missingPermissions: ["workflow:publish"],
    });
    expect(error.detail).toEqual({ missingPermissions: ["workflow:publish"] });
  });

  test("defaults detail to undefined when not supplied", () => {
    expect(new NotFoundError().detail).toBeUndefined();
  });

  test("defaults to the subclass's generic code when no override is given", () => {
    expect(new NotFoundError().code).toBe("not_found");
  });

  test("accepts a caller-supplied code override, independent of the subclass's HTTP status", () => {
    const missing = new NotFoundError(
      "Project not found.",
      undefined,
      "project_not_found",
    );
    expect(missing.code).toBe("project_not_found");
    expect(missing.status).toBe(STATUS_FOR_CODE.not_found);

    const badRequest = new BadRequestError(
      "Project id is malformed.",
      undefined,
      "project_not_found",
    );
    expect(badRequest.code).toBe("project_not_found");
    expect(badRequest.status).toBe(STATUS_FOR_CODE.bad_request);
  });
});

describe("statusFor", () => {
  test("reads the AppError status", () => {
    expect(statusFor(new ConflictError())).toBe(409);
  });

  test("defaults an unclassified error to 500", () => {
    expect(statusFor(new Error("boom"))).toBe(500);
    expect(statusFor("not an error")).toBe(500);
  });
});

describe("toErrorBody", () => {
  test("carries the AppError's own code and message", () => {
    const body = toErrorBody(new NotFoundError("gone"), "req_1");
    expect(body.code).toBe("not_found");
    expect(body.message).toBe("gone");
    expect(body.requestId).toBe("req_1");
  });

  test("masks an unclassified error and never repeats its message", () => {
    const body = toErrorBody(new Error("db password was wrong"), "req_2");
    expect(body.code).toBe("internal");
    expect(body.message).not.toContain("password");
  });

  test("carries validation issues from UnprocessableError", () => {
    const issues = [{ path: "email", message: "invalid" }];
    const body = toErrorBody(new UnprocessableError(issues), "req_3");
    expect(body.issues).toEqual(issues);
  });

  test("carries retryAfterMs from RateLimitedError", () => {
    const body = toErrorBody(new RateLimitedError(2000), "req_4");
    expect(body.retryAfterMs).toBe(2000);
  });

  test("leaves issues and retryAfterMs undefined when not applicable", () => {
    const body = toErrorBody(new NotFoundError(), "req_5");
    expect(body.issues).toBeUndefined();
    expect(body.retryAfterMs).toBeUndefined();
  });

  test("carries detail from any AppError subclass", () => {
    const body = toErrorBody(
      new PaymentRequiredError("Out of credit.", { amountOwedCents: 500 }),
      "req_6",
    );
    expect(body.detail).toEqual({ amountOwedCents: 500 });
  });

  test("leaves detail undefined for an unclassified error", () => {
    const body = toErrorBody(new Error("boom"), "req_7");
    expect(body.detail).toBeUndefined();
  });

  test("carries a caller-supplied code override onto the wire body", () => {
    const body = toErrorBody(
      new NotFoundError("Project not found.", undefined, "project_not_found"),
      "req_8",
    );
    expect(body.code).toBe("project_not_found");
  });
});
