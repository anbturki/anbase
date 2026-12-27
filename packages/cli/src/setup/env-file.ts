import {
  existsSync,
  lstatSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseEnv } from "node:util";
import { KEY_FORMAT, selectKeyEditor, setKey } from "@anbase/scaffold";

export const ENV_FILE = ".env";
export const ENV_EXAMPLE_FILE = ".env.example";

const OWNER_ONLY = 0o600;
const EDITOR = selectKeyEditor(KEY_FORMAT.env);

/** Characters every .env reader takes as they are, unquoted. */
const BARE = /^[\w.:/@+=,~-]*$/;
/** What a double-quoted value cannot hold the same way in Bun, Node and compose. */
const UNQUOTABLE = /["\\$`\r\n]/;

/** Why the value cannot be written to .env as it is; undefined when it can. */
export function unwritable(value: string): string | undefined {
  if (!UNQUOTABLE.test(value)) return undefined;
  return 'cannot hold a line break or any of " \\ $ `';
}

function quoted(value: string): string {
  return BARE.test(value) ? value : `"${value}"`;
}

function valuesIn(text: string): Map<string, string> {
  const values = new Map<string, string>();
  for (const [key, value] of Object.entries(parseEnv(text))) {
    if (value !== undefined) values.set(key, value);
  }
  return values;
}

/** The file a link leads to, which need not exist yet. */
function linkTarget(path: string): string {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat?.isSymbolicLink()) return path;
  return linkTarget(resolve(dirname(path), readlinkSync(path)));
}

/** Readable by the owner only, whatever the file was before, and never half written. */
function replaceFile(path: string, text: string): void {
  const target = linkTarget(path);
  const temporary = `${target}.${process.pid}.tmp`;
  try {
    writeFileSync(temporary, text, { mode: OWNER_ONLY, flag: "wx" });
    renameSync(temporary, target);
  } catch (err) {
    rmSync(temporary, { force: true });
    throw err;
  }
}

/**
 * The project's .env as it will be written: every value it already has stays,
 * and only a missing or empty one is filled.
 */
export class EnvFile {
  readonly created: boolean;
  /** Names the example lists and an existing .env did not. */
  readonly added: readonly string[];
  readonly filled: string[] = [];
  private readonly path: string;
  private readonly original: string;
  private readonly example: string;
  private readonly exampleValues: ReadonlyMap<string, string>;
  private text: string;
  private values: Map<string, string>;

  constructor(root: string) {
    this.path = join(root, ENV_FILE);
    const examplePath = join(root, ENV_EXAMPLE_FILE);
    this.example = existsSync(examplePath)
      ? readFileSync(examplePath, "utf8")
      : "";
    this.exampleValues = valuesIn(this.example);
    this.created = !existsSync(this.path);
    this.original = this.created ? "" : readFileSync(this.path, "utf8");
    this.text = this.created ? this.example : this.original;
    this.values = valuesIn(this.text);
    this.added = this.addMissing();
  }

  get(key: string): string {
    return this.values.get(key) ?? "";
  }

  names(): string[] {
    return [...this.values.keys()];
  }

  /** Sets `key` when it has no value; false when it keeps the one it has. */
  fill(key: string, value: string): boolean {
    if (this.get(key) !== "") return false;
    this.set(key, value);
    return true;
  }

  /** `fill`, which may also replace the value the example gave. */
  enable(key: string, value: string): boolean {
    const current = this.get(key);
    if (current === value) return true;
    const isExample = current === (this.exampleValues.get(key) ?? "");
    if (current !== "" && !isExample) return false;
    this.set(key, value);
    return true;
  }

  save(): void {
    if (this.text === this.original) return;
    replaceFile(this.path, this.text);
  }

  private set(key: string, value: string): void {
    this.write(key, quoted(value));
    this.filled.push(key);
  }

  private addMissing(): string[] {
    const template = Object.entries(EDITOR.parse(this.example) ?? {});
    const missing = template.filter(([key]) => !this.values.has(key));
    for (const [key, source] of missing) this.write(key, String(source));
    return missing.map(([key]) => key);
  }

  private write(key: string, source: string): void {
    const template = { template: this.example };
    this.text = setKey(EDITOR, this.text, [key], source, template);
    this.values = valuesIn(this.text);
  }
}
