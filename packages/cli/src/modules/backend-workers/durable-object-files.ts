import type { Ctx } from "@anbase/scaffold";
import { BACKEND_DIR } from "../paths";
import { MODULE_WARNING_CODE, warn } from "../warnings";
import { containerSeedFor, seedContainerImages } from "./container-files";
import type { ContainerPlan } from "./container-kinds";
import type { WorkerAroundLayer, WorkerBindingTypes } from "./contributions";
import { DURABLE_OBJECT_ROUTE_AUTH } from "./durable-object-kinds";
import {
  authModes,
  durableObjectRoutesSource,
} from "./durable-object-routes-source";
import {
  CUSTOM_PRINCIPAL_SEED,
  durableObjectSeed,
} from "./durable-object-seeds";
import {
  classFilePath,
  customPrincipalPath,
  DURABLE_OBJECT_CLASSES_MODULE,
  DURABLE_OBJECT_ROUTES_MODULE,
  DURABLE_OBJECT_STUBS_MODULE,
  durableObjectBindingTypes,
  durableObjectClassesSource,
  durableObjectStubsSource,
  ROUTE_LAYER,
} from "./durable-object-sources";
import {
  type DurableObjectPlan,
  hasDurableObjects,
  routedObjects,
} from "./durable-objects";

const ROUTES_IMPORT = "./object-routes";

/** The generated files, by path; none without Durable Objects. */
export function durableObjectFiles(
  plan: DurableObjectPlan | undefined,
  typesPath: string,
  scope: string,
  containers: ContainerPlan,
): ReadonlyMap<string, string> {
  if (plan === undefined || !hasDurableObjects(plan)) return new Map();
  const files = new Map([
    [
      `${BACKEND_DIR}/${DURABLE_OBJECT_CLASSES_MODULE}`,
      durableObjectClassesSource(
        plan.objects,
        plan.dir,
        typesPath,
        containers.containers.length > 0,
      ),
    ],
    [
      `${BACKEND_DIR}/${DURABLE_OBJECT_STUBS_MODULE}`,
      durableObjectStubsSource(plan.objects),
    ],
  ]);
  const routed = routedObjects(plan);
  if (routed.length) {
    files.set(
      `${BACKEND_DIR}/${DURABLE_OBJECT_ROUTES_MODULE}`,
      durableObjectRoutesSource({
        scope,
        dir: plan.dir,
        nameMaxLength: plan.nameMaxLength,
        routeScopes: plan.routeScopes,
        routed,
      }),
    );
  }
  return files;
}

/** Each class's own file, written once; an existing file is the project's and stays. */
export async function seedDurableObjects(
  ctx: Ctx,
  plan: DurableObjectPlan,
  containers: ContainerPlan,
): Promise<void> {
  for (const spec of plan.objects) {
    const seed =
      containerSeedFor(containers, spec.binding, plan.dir) ??
      durableObjectSeed(spec, plan.dir);
    await ctx.seed(`${BACKEND_DIR}/${classFilePath(plan.dir, spec)}`, seed);
  }
  await seedContainerImages(ctx, containers);
  const custom = authModes(routedObjects(plan)).includes(
    DURABLE_OBJECT_ROUTE_AUTH.custom,
  );
  if (custom) {
    await ctx.seed(
      `${BACKEND_DIR}/${customPrincipalPath(plan.dir)}`,
      CUSTOM_PRINCIPAL_SEED,
    );
  }
}

export function durableObjectTypes(
  plan: DurableObjectPlan,
): WorkerBindingTypes {
  if (!hasDurableObjects(plan)) return { fields: {} };
  return durableObjectBindingTypes(plan.objects, plan.dir);
}

/** The routes' layer, innermost in `around`, so the other layers' bindings are in scope when it authenticates. */
export function durableObjectRouteLayer(
  plan: DurableObjectPlan,
): WorkerAroundLayer | undefined {
  if (!routedObjects(plan).length) return undefined;
  return {
    imports: [{ from: ROUTES_IMPORT, named: [ROUTE_LAYER] }],
    layer: ROUTE_LAYER,
  };
}

/** A public route is a choice the answers spell out, said again on every apply. */
export function warnPublicRoutes(ctx: Ctx, plan: DurableObjectPlan): void {
  for (const { binding, route } of routedObjects(plan)) {
    if (route?.auth !== DURABLE_OBJECT_ROUTE_AUTH.none) continue;
    warn(
      ctx,
      MODULE_WARNING_CODE.PUBLIC_ROUTE,
      `backend-workers: ${binding}'s route ${route.prefix}/<name> is public (durableObjectRouteAuth none): anyone can reach its object's canConnect, which refuses everyone until you write it.`,
    );
  }
}
