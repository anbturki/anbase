import type { ProjectView } from "@anbase/scaffold";

// `client` is a hard `requires` of the auth module, so its manifest entry -
// and its `ClientAnswers.sameOriginApiProxy` answer - is always already
// recorded by the time auth's apply() runs (the runner records each module's
// manifest entry immediately after that module's own apply() completes, in
// topological order).
export function usesSameOriginApiProxy(
  ctx: Pick<ProjectView, "manifest">,
): boolean {
  return ctx.manifest.modules.client?.answers?.sameOriginApiProxy === true;
}
