import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  mock,
  test,
} from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { REGISTRY, type RegistryItemId } from "../src/registry";

// Renders the passkey screens a project copies, against the real
// @anbase/auth-ui build, with the browser's WebAuthn API and the AuthPort
// replaced by fakes. The JSX lives in a harness written next to the copies,
// so it resolves the same packages they do.
const REPO = join(import.meta.dir, "../../..");
const ITEMS: readonly RegistryItemId[] = [
  "passkey-manager",
  "passkey-sign-in-button",
];
const WORKSPACE_PACKAGES = ["auth-ui", "components", "ui"] as const;
const SAVED_CREDENTIAL = Reflect.get(globalThis, "PublicKeyCredential");

const HARNESS = `import { AuthConfigProvider, AuthPortProvider, resolveAuthConfig } from "@anbase/auth-ui";
import type { ReactNode } from "react";
import { PasskeyManager } from "./components/auth/passkey-manager";
import { PasskeySignInButton } from "./components/auth/passkey-sign-in-button";

function wrap(node: ReactNode, passkey: object, locale: string) {
  return (
    <AuthPortProvider value={{ passkey }}>
      <AuthConfigProvider value={resolveAuthConfig({ locale })}>{node}</AuthConfigProvider>
    </AuthPortProvider>
  );
}

export function manager(passkey: object, locale: string) {
  return wrap(<PasskeyManager />, passkey, locale);
}

export function signInButton(passkey: object, onSignedIn: () => void) {
  return wrap(<PasskeySignInButton onSignedIn={onSignedIn} />, passkey, "en");
}

export function customManager(passkey: object) {
  return wrap(
    <PasskeyManager
      formatDate={() => "launch day"}
      headingLevel={3}
      icon={<span data-testid="custom-icon" />}
      showNameField={false}
    />,
    passkey,
    "en",
  );
}

export function shortNameManager(passkey: object) {
  return wrap(<PasskeyManager nameMaxLength={10} />, passkey, "en");
}

export function customButton(passkey: object) {
  return wrap(
    <PasskeySignInButton
      autoFill={false}
      icon={<span data-testid="custom-icon" />}
      onSignedIn={() => undefined}
      wrapperClassName="custom-wrapper"
    />,
    passkey,
    "en",
  );
}
`;

type Renderable = Parameters<typeof render>[0];
type Build = (...args: never[]) => Renderable;

interface Harness {
  manager(passkey: object, locale: string): Renderable;
  signInButton(passkey: object, onSignedIn: () => void): Renderable;
  customManager(passkey: object): Renderable;
  shortNameManager(passkey: object): Renderable;
  customButton(passkey: object): Renderable;
}

type Result = { error: { message: string; code?: string } | null };
const OK: Result = { error: null };

let dir: string;
let harness: Harness;

function link(name: string, target: string): void {
  const path = join(dir, "node_modules", name);
  mkdirSync(dirname(path), { recursive: true });
  symlinkSync(target, path);
}

function packageDir(name: string, from: string): string {
  return dirname(Bun.resolveSync(`${name}/package.json`, from));
}

function isBuild(value: unknown): value is Build {
  return typeof value === "function";
}

function loadHarness(module: Record<string, unknown>): Harness {
  const {
    manager,
    signInButton,
    customManager,
    shortNameManager,
    customButton,
  } = module;
  const builds = [
    manager,
    signInButton,
    customManager,
    shortNameManager,
    customButton,
  ];
  if (
    !isBuild(manager) ||
    !isBuild(signInButton) ||
    !isBuild(customManager) ||
    !isBuild(shortNameManager) ||
    !isBuild(customButton)
  ) {
    throw new Error(`harness exports missing (${builds.length} expected)`);
  }
  return {
    manager,
    signInButton,
    customManager,
    shortNameManager,
    customButton,
  };
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "anbase-registry-render-"));
  const components = join(REPO, "packages/components");
  for (const name of WORKSPACE_PACKAGES)
    link(`@anbase/${name}`, join(REPO, "packages", name));
  link("react", packageDir("react", components));
  link("lucide-react", packageDir("lucide-react", components));
  writeFileSync(
    join(dir, "tsconfig.json"),
    JSON.stringify({ compilerOptions: { jsx: "react-jsx" } }),
  );
  for (const id of ITEMS) {
    for (const file of REGISTRY[id].files) {
      mkdirSync(dirname(join(dir, file.target)), { recursive: true });
      writeFileSync(join(dir, file.target), file.content);
    }
  }
  writeFileSync(join(dir, "src/harness.tsx"), HARNESS);
  harness = loadHarness(await import(join(dir, "src/harness.tsx")));
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

afterEach(() => {
  cleanup();
  Reflect.set(globalThis, "PublicKeyCredential", SAVED_CREDENTIAL);
});

function mockWebAuthn(conditional: boolean): void {
  class FakePublicKeyCredential {}
  Reflect.set(
    FakePublicKeyCredential,
    "isConditionalMediationAvailable",
    async () => conditional,
  );
  Reflect.set(globalThis, "PublicKeyCredential", FakePublicKeyCredential);
}

function withoutWebAuthn(): void {
  Reflect.deleteProperty(globalThis, "PublicKeyCredential");
}

const LAPTOP = {
  id: "pk1",
  name: "Laptop",
  createdAt: new Date("2026-10-01T12:00:00Z"),
  backedUp: true,
};

function fakePasskeys(initial: (typeof LAPTOP)[]) {
  let stored = initial;
  return {
    signIn: mock(async (_input?: { autoFill?: boolean }) => OK),
    register: mock(async () => {
      stored = [
        ...stored,
        { ...LAPTOP, id: "pk2", name: "Phone", backedUp: false },
      ];
      return OK;
    }),
    list: mock(async () => ({ passkeys: stored, error: null })),
    remove: mock(async ({ id }: { id: string }) => {
      stored = stored.filter((passkey) => passkey.id !== id);
      return OK;
    }),
  };
}

describe("PasskeyManager", () => {
  test("lists each passkey with its name, the day it was added and whether it syncs", async () => {
    mockWebAuthn(false);
    render(harness.manager(fakePasskeys([LAPTOP]), "en"));
    expect(await screen.findByText("Laptop")).toBeTruthy();
    expect(
      screen.getByText("Added Oct 1, 2026 · Synced across your devices"),
    ).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Passkeys" })).toBeTruthy();
  });

  test("deleting asks first with focus on Cancel, then deletes and moves focus to the heading", async () => {
    mockWebAuthn(false);
    const passkey = fakePasskeys([LAPTOP]);
    render(harness.manager(passkey, "en"));
    fireEvent.click(
      await screen.findByRole("button", { name: "Delete Laptop" }),
    );
    const cancel = screen.getByRole("button", { name: "Cancel" });
    expect(document.activeElement).toBe(cancel);
    const confirm = screen.getByRole("button", { name: "Delete" });
    expect(confirm.getAttribute("aria-describedby")).toBeTruthy();
    await act(async () => fireEvent.click(confirm));
    expect(passkey.remove).toHaveBeenCalledWith({ id: "pk1" });
    expect((await screen.findByRole("status")).textContent).toBe(
      "Passkey deleted.",
    );
    expect(screen.getByText(/No passkeys yet/)).toBeTruthy();
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "Passkeys" }),
    );
  });

  test("Escape or Cancel closes the confirm and returns focus to the row's Delete", async () => {
    mockWebAuthn(false);
    const passkey = fakePasskeys([LAPTOP]);
    render(harness.manager(passkey, "en"));
    const trigger = await screen.findByRole("button", {
      name: "Delete Laptop",
    });
    fireEvent.click(trigger);
    fireEvent.keyDown(screen.getByRole("button", { name: "Cancel" }), {
      key: "Escape",
    });
    const reopened = await screen.findByRole("button", {
      name: "Delete Laptop",
    });
    await waitFor(() => expect(document.activeElement).toBe(reopened));
    fireEvent.click(reopened);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Delete Laptop" }),
      ),
    );
    expect(passkey.remove).not.toHaveBeenCalled();
  });

  test("adding one passes the trimmed name, reloads the list and clears the field", async () => {
    mockWebAuthn(false);
    const passkey = fakePasskeys([]);
    render(harness.manager(passkey, "en"));
    const field = await screen.findByLabelText("Name (optional)");
    fireEvent.change(field, { target: { value: "  Phone " } });
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "Add a passkey" })),
    );
    expect(passkey.register).toHaveBeenCalledWith({ name: "Phone" });
    expect(await screen.findByText("Phone")).toBeTruthy();
    expect(field).toHaveProperty("value", "");
  });

  test("a browser without WebAuthn is told so instead of offered the form", async () => {
    withoutWebAuthn();
    render(harness.manager(fakePasskeys([]), "en"));
    expect(
      await screen.findByText("This browser cannot use passkeys."),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add a passkey" })).toBeNull();
  });

  test("takes its copy from the config's locale", async () => {
    mockWebAuthn(false);
    render(harness.manager(fakePasskeys([]), "ar"));
    expect(
      await screen.findByRole("heading", { name: "مفاتيح المرور" }),
    ).toBeTruthy();
  });
});

describe("PasskeyManager options", () => {
  test("headingLevel, icon, formatDate and showNameField change what renders", async () => {
    mockWebAuthn(false);
    render(harness.customManager(fakePasskeys([LAPTOP])));
    const heading = await screen.findByRole("heading", { name: "Passkeys" });
    expect(heading.tagName).toBe("H3");
    expect(
      screen.getByText("Added launch day · Synced across your devices"),
    ).toBeTruthy();
    expect(screen.getAllByTestId("custom-icon")).toHaveLength(2);
    expect(screen.queryByLabelText("Name (optional)")).toBeNull();
  });

  test("nameMaxLength caps the name field (64 by default)", async () => {
    mockWebAuthn(false);
    render(harness.shortNameManager(fakePasskeys([])));
    const short = await screen.findByLabelText("Name (optional)");
    expect(short.getAttribute("maxlength")).toBe("10");
    cleanup();
    render(harness.manager(fakePasskeys([]), "en"));
    const standard = await screen.findByLabelText("Name (optional)");
    expect(standard.getAttribute("maxlength")).toBe("64");
  });

  test("a failed delete keeps the confirm open with focus on Cancel", async () => {
    mockWebAuthn(false);
    const passkey = fakePasskeys([LAPTOP]);
    passkey.remove.mockImplementation(async () => ({
      error: { message: "down" },
    }));
    render(harness.manager(passkey, "en"));
    fireEvent.click(
      await screen.findByRole("button", { name: "Delete Laptop" }),
    );
    const destructive = screen.getByRole("button", { name: "Delete" });
    destructive.focus();
    await act(async () => fireEvent.click(destructive));
    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      "down",
    );
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Cancel" }),
    );
  });
});

describe("PasskeySignInButton options", () => {
  test("icon and wrapperClassName render; autoFill={false} never arms autofill", async () => {
    mockWebAuthn(true);
    const passkey = fakePasskeys([]);
    const view = render(harness.customButton(passkey));
    await screen.findByRole("button", { name: "Sign in with a passkey" });
    expect(screen.getByTestId("custom-icon")).toBeTruthy();
    expect(view.container.querySelector(".custom-wrapper")).not.toBeNull();
    await act(async () => undefined);
    expect(passkey.signIn).not.toHaveBeenCalled();
  });
});

describe("PasskeySignInButton", () => {
  test("renders nothing in a browser without WebAuthn", async () => {
    withoutWebAuthn();
    const view = render(
      harness.signInButton(fakePasskeys([]), () => undefined),
    );
    await act(async () => undefined);
    expect(view.container.innerHTML).toBe("");
  });

  test("arms autofill on mount and signs in from the button", async () => {
    mockWebAuthn(true);
    const passkey = fakePasskeys([]);
    passkey.signIn.mockImplementation(async (input) =>
      input?.autoFill ? new Promise<Result>(() => undefined) : OK,
    );
    const onSignedIn = mock(() => undefined);
    render(harness.signInButton(passkey, onSignedIn));
    const button = await screen.findByRole("button", {
      name: "Sign in with a passkey",
    });
    await waitFor(() =>
      expect(passkey.signIn).toHaveBeenCalledWith({ autoFill: true }),
    );
    await act(async () => fireEvent.click(button));
    expect(passkey.signIn).toHaveBeenLastCalledWith({});
    expect(onSignedIn).toHaveBeenCalledTimes(1);
  });
});
