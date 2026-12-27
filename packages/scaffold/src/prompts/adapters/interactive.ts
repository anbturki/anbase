import * as clack from "@clack/prompts";
import { CANCELLED_MESSAGE, PromptCancelledError } from "../errors";
import type { PromptsApi } from "../port";
import { clackDisplay, type PromptIo } from "./display";

/** Asks through clack. A cancelled prompt throws, so the caller exits 130 instead of 0. */
export function interactivePrompts(io?: PromptIo): PromptsApi {
  function unwrap<T>(value: T | symbol): T {
    if (clack.isCancel(value)) {
      clack.cancel(CANCELLED_MESSAGE, io);
      throw new PromptCancelledError();
    }
    if (typeof value === "symbol") {
      throw new Error("Unexpected non-cancel symbol returned from prompt");
    }
    return value;
  }

  return {
    ...clackDisplay(io),
    async text(opts) {
      const userValidate = opts.validate;
      const result = await clack.text({
        ...io,
        message: opts.message,
        placeholder: opts.placeholder,
        defaultValue: opts.defaultValue,
        validate: userValidate
          ? (value: string | undefined) => userValidate(value ?? "")
          : undefined,
      });
      return unwrap(result);
    },
    async password(opts) {
      const userValidate = opts.validate;
      const result = await clack.password({
        ...io,
        message: opts.message,
        validate: userValidate
          ? (value: string | undefined) => userValidate(value ?? "")
          : undefined,
      });
      // clack gives undefined, not "", for an empty answer.
      return unwrap(result) ?? "";
    },
    async confirm(opts) {
      const result = await clack.confirm({
        ...io,
        message: opts.message,
        initialValue: opts.initialValue,
      });
      return unwrap(result);
    },
    async select(opts) {
      const result = await clack.select({
        ...io,
        message: opts.message,
        options: [...opts.options],
      });
      return unwrap(result);
    },
    async multiselect(opts) {
      const result = await clack.multiselect({
        ...io,
        message: opts.message,
        options: [...opts.options],
        initialValues: opts.initialValues ? [...opts.initialValues] : undefined,
        required: opts.required,
      });
      return unwrap(result);
    },
  };
}
