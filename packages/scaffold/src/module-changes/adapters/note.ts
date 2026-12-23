import type { ModuleChangeHandler, UpgradeNote } from "../port";

/** A note changes nothing on disk: its steps are the project's to take. */
export const noteHandler: ModuleChangeHandler<UpgradeNote> = {
  report(note) {
    return { summary: note.summary, nextSteps: note.steps ?? [] };
  },
  async apply() {},
};
