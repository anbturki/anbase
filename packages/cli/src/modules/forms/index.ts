import type { Ctx } from "@anbase/scaffold";
import type { BuiltInModule } from "../../module-ids";
import { anbaseSpec } from "../../versions";
import { externalSpecs, modulePackages } from "../external-packages";
import { CLIENT_DIR } from "../paths";
import { addTailwindSource, removeTailwindSource } from "../tailwind-source";

const MODULE_VERSION = "0.1.1";

const FORMS_PACKAGE = "@anbase/forms";

export const FORMS_EXTERNAL_PACKAGES = modulePackages(["zod"]);

const formsModule: BuiltInModule = {
  id: "forms",
  name: "Forms on @anbase/forms",
  description:
    "Adds @anbase/forms to apps/client - useZodForm plus the Form/FormField/FormLabel/FormMessage set styled on the same tokens - and registers it with Tailwind's class scanner. react-hook-form, @hookform/resolvers and zod come with the package; only zod is installed directly, for the app's own schemas.",
  category: "forms",
  version: MODULE_VERSION,
  requires: ["base", "anbase", "client", "ui"],
  defaultEnabled: true,

  async apply(ctx: Ctx) {
    const external = await externalSpecs(
      ctx,
      CLIENT_DIR,
      FORMS_EXTERNAL_PACKAGES,
    );
    await ctx.bunAdd(CLIENT_DIR, [anbaseSpec(FORMS_PACKAGE), ...external]);
    await addTailwindSource(ctx, FORMS_PACKAGE);
  },

  async revert(ctx: Ctx) {
    // zod stays. This module installs it for the *app's own* schemas, not for
    // its own use - @anbase/forms brings its own copy - so removing it here
    // would break user code that has nothing to do with this module.
    await ctx.bunRemove(CLIENT_DIR, [FORMS_PACKAGE]);
    await removeTailwindSource(ctx, FORMS_PACKAGE);
  },
};

export default formsModule;
