import { join } from "node:path";
import { fileIdentity } from "./upgrade-dropped-disk";

/**
 * Finds the rendered path a dropped one is the same file as: by `dev:ino`
 * against every rendered path that exists (a case or Unicode-normalisation
 * rename the disk folds, or a rendered path the project made a link to it),
 * else by spelling when neither exists yet.
 */
export class RenderedFiles {
  private constructor(
    private readonly cwd: string,
    private readonly paths: readonly string[],
    private readonly byIdentity: ReadonlyMap<string, string>,
  ) {}

  static async of(
    cwd: string,
    rendered: Readonly<Record<string, unknown>>,
  ): Promise<RenderedFiles> {
    const paths = Object.keys(rendered);
    const byIdentity = new Map<string, string>();
    for (const path of paths) {
      const identity = await fileIdentity(join(cwd, path));
      if (identity !== null) byIdentity.set(identity, path);
    }
    return new RenderedFiles(cwd, paths, byIdentity);
  }

  async sameFileAs(path: string): Promise<string | undefined> {
    const identity = await fileIdentity(join(this.cwd, path));
    if (identity !== null) return this.byIdentity.get(identity);
    const folded = fold(path);
    return this.paths.find((rendered) => fold(rendered) === folded);
  }
}

function fold(path: string): string {
  return path.normalize("NFC").toLowerCase();
}
