import { join } from "node:path";
import {
  INSTALL_COMMAND as BUN,
  readPkg,
  WORKSPACE_MANAGER,
} from "@anbase/scaffold";
import { PACKAGE_MANIFEST } from "../../constants";
import { EjectError } from "../../errors";
import { assertVersion } from "../../names";
import { type CommandRunner, runQuiet } from "../../run";
import type { WorkspaceManagerPort } from "../port";
import { installedFromLock, LOCKFILE } from "./bun-lockfile";
import {
  applyPackageEdits,
  dropLink,
  setDeclarations,
  setLink,
} from "./bun-package-json";
import { dependentsOf, resolveInProject } from "./node-modules-graph";
import {
  declarationsOf,
  isCoveredByWorkspaces,
  listWorkspaces,
  workspacePatterns,
} from "./package-json-workspaces";

const WORKSPACE_PROTOCOL = "workspace:";
/** The range Bun links to the workspace member of the same name. */
const WORKSPACE_RANGE = `${WORKSPACE_PROTOCOL}*`;

/** Bun workspaces: `bun pm pkg` edits, `bun.lock`, `bun install` and `bun info`. */
export function bunWorkspaceManager(
  cwd: string,
  run: CommandRunner,
): WorkspaceManagerPort {
  const install = async () => {
    await run(BUN, ["install"], { cwd });
  };
  return {
    kind: WORKSPACE_MANAGER.bun,
    lockfile: LOCKFILE,
    installed: (name) => installedFromLock(cwd, name),
    async covers(dir) {
      const root = await readPkg(join(cwd, PACKAGE_MANIFEST));
      return isCoveredByWorkspaces(workspacePatterns(root), dir);
    },
    workspaces: () => listWorkspaces(cwd),
    resolve: (name, workspace) => resolveInProject(cwd, workspace, name),
    declarations: (name, except) => declarationsOf(cwd, name, except),
    editPackage: (dir, edits) => applyPackageEdits(run, dir, edits),
    linkSpec: () => WORKSPACE_RANGE,
    isLinked: (declaration) => declaration.spec.startsWith(WORKSPACE_PROTOCOL),
    async hasLink(name, link) {
      const entries: unknown = (await readPkg(join(cwd, PACKAGE_MANIFEST)))[
        link
      ];
      return typeof entries === "object" && entries !== null && name in entries;
    },
    async attach(name, declarations, link) {
      await setLink(run, cwd, name, link, WORKSPACE_RANGE);
      await setDeclarations(
        run,
        cwd,
        name,
        declarations,
        () => WORKSPACE_RANGE,
      );
    },
    async restore(name, declarations, link) {
      await setDeclarations(run, cwd, name, declarations, (d) => d.spec);
      await dropLink(run, cwd, name, link);
    },
    install,
    /**
     * Bun 1.4.2 keeps resolving the package to the workspace from `bun.lock`
     * when the link entry goes in the same install as the copy, or before
     * it, and fails with "Workspace dependency not found". So: link entry
     * and declarations to the published range, install; copy gone, install;
     * link entry gone, install.
     */
    async detach(request) {
      const { name, link, linkRange } = request;
      await setLink(run, cwd, name, link, linkRange);
      await setDeclarations(
        run,
        cwd,
        name,
        request.declarations,
        request.specFor,
      );
      await install();
      await request.removeCopy();
      await install();
      await dropLink(run, cwd, request.name, request.link);
      await install();
    },
    async latestPublished(name) {
      const step = `Reading the latest ${name} from the registry`;
      const out = await runQuiet(
        run,
        step,
        BUN,
        ["info", name, "version"],
        cwd,
      );
      const version = out.trim();
      try {
        assertVersion("The registry", version);
      } catch {
        throw new EjectError(
          `The registry answered "${version}" for the latest ${name}.`,
        );
      }
      return version;
    },
    async dependents(name, copyDir) {
      return dependentsOf(cwd, await listWorkspaces(cwd), name, copyDir);
    },
  };
}
