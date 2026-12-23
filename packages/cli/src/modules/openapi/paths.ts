import { BACKEND_DIR } from "../paths";

/** The package Elysia's docs install (elysiajs.com/plugins/openapi); `@elysiajs/openapi` is the same code under its older name. */
export const OPENAPI_PACKAGE = "@elysia/openapi";

export const OPENAPI_LIB_DIR = `${BACKEND_DIR}/src/lib`;
export const OPENAPI_LIB_FILE = {
  file: "openapi",
  exported: "openapiRoutes",
} as const;
export const OPENAPI_LIB_PATH = `${OPENAPI_LIB_DIR}/${OPENAPI_LIB_FILE.file}.ts`;
