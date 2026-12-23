import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  spyOn,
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
import {
  REGISTRY_DEPENDENCY_SPECS,
  spec,
} from "../src/registry/dependency-specs";
import drawerItem from "../src/registry/items/drawer";

// Type-checks and renders the drawer a project copies, against the real
// @base-ui/react and @anbase/ui. The JSX lives in a harness written next to
// the copy, so it resolves the same packages the copy does.
const REPO = join(import.meta.dir, "../../..");
const CLI = join(REPO, "packages/cli");
const TSC = join(REPO, "node_modules/.bin/tsc");
const TSC_TIMEOUT_MS = 60_000;

const HARNESS = `import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "./components/ui/drawer";
import type { ComponentProps } from "react";

function FancyButton(props: ComponentProps<"button">) {
  return <button type="button" data-fancy="" {...props} />;
}

export function renderedTrigger() {
  return (
    <Drawer>
      <DrawerTrigger render={<FancyButton />}>Open</DrawerTrigger>
      <DrawerContent>
        <DrawerTitle>Filters</DrawerTitle>
      </DrawerContent>
    </Drawer>
  );
}

type RootProps = Omit<ComponentProps<typeof Drawer>, "children">;
type ContentProps = Omit<ComponentProps<typeof DrawerContent>, "children">;

export function sheet(root: RootProps = {}, content: ContentProps = {}) {
  return (
    <Drawer {...root}>
      <DrawerTrigger>Open</DrawerTrigger>
      <DrawerContent {...content}>
        <DrawerHeader>
          <DrawerTitle>Filters</DrawerTitle>
          <DrawerDescription>Narrow the list.</DrawerDescription>
        </DrawerHeader>
        <DrawerFooter>
          <DrawerClose>Done</DrawerClose>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
`;

type Renderable = Parameters<typeof render>[0];
type Sheet = (root?: object, content?: object) => Renderable;
type Build = () => Renderable;

let dir: string;
let sheet: Sheet;
let renderedTrigger: Build;

function link(name: string, target: string): void {
  const path = join(dir, "node_modules", name);
  mkdirSync(dirname(path), { recursive: true });
  symlinkSync(target, path);
}

function packageDir(name: string, from: string): string {
  return dirname(Bun.resolveSync(`${name}/package.json`, from));
}

function isSheet(value: unknown): value is Sheet {
  return typeof value === "function";
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "anbase-registry-drawer-"));
  link("@anbase/ui", join(REPO, "packages/ui"));
  for (const name of ["react", "react-dom", "@types/react", "@base-ui/react"]) {
    link(name, packageDir(name, CLI));
  }
  for (const file of drawerItem.files) {
    mkdirSync(dirname(join(dir, file.target)), { recursive: true });
    writeFileSync(join(dir, file.target), file.content);
  }
  writeFileSync(join(dir, "src/harness.tsx"), HARNESS);
  writeFileSync(
    join(dir, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        strict: true,
        noEmit: true,
        jsx: "react-jsx",
        module: "esnext",
        moduleResolution: "bundler",
        target: "es2022",
        lib: ["dom", "es2022"],
        skipLibCheck: true,
        types: [],
      },
      include: ["src/**/*.tsx"],
    }),
  );
  const harness = await import(join(dir, "src/harness.tsx"));
  if (!isSheet(harness.sheet) || !isSheet(harness.renderedTrigger)) {
    throw new Error("harness exports missing");
  }
  sheet = harness.sheet;
  renderedTrigger = harness.renderedTrigger;
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

afterEach(() => {
  cleanup();
});

function popup(): HTMLElement {
  const element = document.querySelector<HTMLElement>(
    '[data-slot="drawer-content"]',
  );
  if (element === null) {
    throw new Error("drawer is not open");
  }
  return element;
}

async function open(root?: object, content?: object): Promise<HTMLElement> {
  render(sheet(root, content));
  const trigger = screen.getByRole("button", { name: "Open" });
  await act(async () => fireEvent.click(trigger));
  await screen.findByRole("dialog", { name: "Filters" });
  return trigger;
}

const LAYOUT_HEIGHT_PX = 800;
const HALF_SNAP_OFFSET = "400px";
const UP_HALF_SNAP_OFFSET = "-400px";
const SNAP_OFFSET_VAR = "--drawer-snap-point-offset";

// happy-dom does no layout; snap points resolve against the measured heights.
function stubLayoutHeight(height: number): () => void {
  const original = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    "offsetHeight",
  );
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get: () => height,
  });
  return () => {
    if (original !== undefined) {
      Object.defineProperty(HTMLElement.prototype, "offsetHeight", original);
    }
  };
}

function snapOffset(): string {
  return popup().style.getPropertyValue(SNAP_OFFSET_VAR);
}

async function drag(
  path: readonly number[],
  beforeRelease: () => void = () => undefined,
): Promise<void> {
  const grabber = popup().querySelector('[data-slot="drawer-grabber"]');
  if (grabber === null) {
    throw new Error("drawer grabber missing");
  }
  const pointer = {
    pointerId: 1,
    pointerType: "mouse",
    button: 0,
    clientX: 10,
  };
  // happy-dom does no layout, so hit-testing finds nothing under the pointer.
  const hit = spyOn(document, "elementFromPoint").mockReturnValue(grabber);
  await act(async () => {
    fireEvent.pointerDown(grabber, { ...pointer, buttons: 1, clientY: 0 });
    for (const clientY of path) {
      fireEvent.pointerMove(grabber, { ...pointer, buttons: 1, clientY });
    }
    beforeRelease();
    fireEvent.pointerUp(grabber, {
      ...pointer,
      buttons: 0,
      clientY: path.at(-1),
    });
  });
  hit.mockRestore();
}

describe("drawer registry item", () => {
  test("installs @base-ui/react at the evaluated range, and nothing imports vaul", () => {
    expect(drawerItem.dependencies).toEqual([
      spec(REGISTRY_DEPENDENCY_SPECS.baseUiReact),
    ]);
    expect(spec(REGISTRY_DEPENDENCY_SPECS.baseUiReact)).toBe(
      `@base-ui/react@${REGISTRY_DEPENDENCY_SPECS.baseUiReact.range}`,
    );
    for (const file of drawerItem.files) {
      expect(file.content).not.toContain("vaul");
    }
  });

  test(
    "the copied file type-checks against the packages it imports",
    () => {
      const result = Bun.spawnSync([TSC, "-p", "tsconfig.json"], { cwd: dir });
      const output = `${result.stdout.toString()}${result.stderr.toString()}`;
      expect({ exitCode: result.exitCode, output }).toEqual({
        exitCode: 0,
        output: "",
      });
    },
    TSC_TIMEOUT_MS,
  );
});

describe("Drawer", () => {
  test("opens a dialog named by its title and described by its description, hiding the page behind it", async () => {
    await open();
    const dialog = screen.getByRole("dialog", { name: "Filters" });
    expect(dialog).toBe(popup());
    const describedBy = dialog.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(describedBy)?.textContent).toBe(
      "Narrow the list.",
    );
    expect(screen.queryByRole("button", { name: "Open" })).toBeNull();
  });

  test("defaults to a bottom sheet with an overlay and a decorative grabber", async () => {
    await open();
    expect(popup().getAttribute("data-swipe-direction")).toBe("down");
    const grabber = popup().querySelector('[data-slot="drawer-grabber"]');
    expect(grabber?.getAttribute("aria-hidden")).toBe("true");
    expect(
      document.querySelector('[data-slot="drawer-overlay"]'),
    ).not.toBeNull();
    expect(
      popup().querySelector('[data-slot="drawer-body"]')?.textContent,
    ).toContain("Filters");
  });

  test("moves focus into the drawer, and Escape closes it and returns focus to the trigger", async () => {
    const trigger = await open();
    await waitFor(() =>
      expect(popup().contains(document.activeElement)).toBe(true),
    );
    await act(async () =>
      fireEvent.keyDown(document.activeElement ?? document.body, {
        key: "Escape",
      }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Filters" })).toBeNull(),
    );
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  test("Tab past the last control wraps focus back into the drawer", async () => {
    await open();
    const done = screen.getByRole("button", { name: "Done" });
    await waitFor(() =>
      expect(popup().contains(document.activeElement)).toBe(true),
    );
    await act(async () => done.focus());
    const guards = document.querySelectorAll<HTMLElement>(
      "[data-base-ui-focus-guard]",
    );
    const trailing = [...guards].find(
      (guard) =>
        popup().compareDocumentPosition(guard) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    );
    if (trailing === undefined) {
      throw new Error("trailing focus guard missing");
    }
    await act(async () => trailing.focus());
    await waitFor(() =>
      expect(popup().contains(document.activeElement)).toBe(true),
    );
    expect(document.activeElement).not.toBe(trailing);
  });

  test("the panel follows a drag on its grabber and is dismissed past the threshold", async () => {
    await open();
    await drag([40, 120, 240, 400], () => {
      expect(popup().style.getPropertyValue("--drawer-swipe-movement-y")).toBe(
        "360px",
      );
    });
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Filters" })).toBeNull(),
    );
  });

  test("a drag against the swipe direction leaves it open", async () => {
    await open();
    await drag([-40, -120, -240]);
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(screen.getByRole("dialog", { name: "Filters" })).toBe(popup());
    expect(popup().hasAttribute("data-open")).toBe(true);
    expect(popup().hasAttribute("data-ending-style")).toBe(false);
  });

  test("a press on the overlay closes it", async () => {
    await open();
    const overlay = document.querySelector('[data-slot="drawer-overlay"]');
    if (overlay === null) {
      throw new Error("overlay missing");
    }
    await act(async () => {
      fireEvent.pointerDown(overlay, { pointerType: "mouse", button: 0 });
      fireEvent.mouseDown(overlay, { button: 0 });
      fireEvent.pointerUp(overlay, { pointerType: "mouse", button: 0 });
      fireEvent.mouseUp(overlay, { button: 0 });
      fireEvent.click(overlay);
    });
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Filters" })).toBeNull(),
    );
  });

  test("DrawerClose closes it", async () => {
    await open();
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "Done" })),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Filters" })).toBeNull(),
    );
  });

  test("a trigger rendered through render= keeps the element and opens the drawer", async () => {
    render(renderedTrigger());
    const trigger = screen.getByRole("button", { name: "Open" });
    expect(trigger.hasAttribute("data-fancy")).toBe(true);
    await act(async () => fireEvent.click(trigger));
    expect(await screen.findByRole("dialog", { name: "Filters" })).toBe(
      popup(),
    );
  });

  test("swipeDirection picks the edge the panel sits on", async () => {
    await open({ swipeDirection: "right" });
    expect(popup().getAttribute("data-swipe-direction")).toBe("right");
    expect(popup().className).toContain("data-[swipe-direction=right]:right-0");
  });

  test("showGrabber and showOverlay drop the grabber and the overlay", async () => {
    await open({}, { showGrabber: false, showOverlay: false });
    expect(popup().querySelector('[data-slot="drawer-grabber"]')).toBeNull();
    expect(document.querySelector('[data-slot="drawer-overlay"]')).toBeNull();
  });

  test("className, overlayClassName and bodyClassName merge onto their parts", async () => {
    await open(
      {},
      {
        className: "custom-panel",
        overlayClassName: "custom-overlay",
        bodyClassName: "custom-body",
      },
    );
    expect(popup().className).toContain("custom-panel");
    expect(popup().className).toContain("fixed");
    const overlay = document.querySelector('[data-slot="drawer-overlay"]');
    expect(overlay?.className).toContain("custom-overlay");
    expect(overlay?.className).toContain("bg-overlay/80");
    const body = popup().querySelector('[data-slot="drawer-body"]');
    expect(body?.className).toContain("custom-body");
  });

  test("a state function className receives the popup state", async () => {
    await open(
      {},
      {
        className: (state: { swipeDirection: string }) =>
          `edge-${state.swipeDirection}`,
      },
    );
    expect(popup().className).toContain("edge-down");
    expect(popup().className).toContain("fixed");
  });
});

describe("Drawer snap points", () => {
  let restoreLayout: () => void = () => undefined;

  beforeAll(() => {
    restoreLayout = stubLayoutHeight(LAYOUT_HEIGHT_PX);
  });

  afterAll(() => {
    restoreLayout();
  });

  const halfOpen = (swipeDirection: string) => ({
    swipeDirection,
    snapPoints: [0.5, 1],
    defaultSnapPoint: 0.5,
  });

  test("both vertical sheets translate by the snap offset", () => {
    const translate =
      "[--drawer-translate:translate3d(0,calc(var(--drawer-snap-point-offset,0px)+var(--drawer-swipe-movement-y,0px)),0)]";
    const popupClasses = drawerItem.files[0]?.content ?? "";
    expect(popupClasses).toContain(`data-[swipe-direction=down]:${translate}`);
    expect(popupClasses).toContain(`data-[swipe-direction=up]:${translate}`);
  });

  test("a down sheet at half height is pushed down by half its height", async () => {
    await open(halfOpen("down"));
    await waitFor(() => expect(snapOffset()).toBe(HALF_SNAP_OFFSET));
  });

  test("an up sheet at half height is pulled up by half its height", async () => {
    await open(halfOpen("up"));
    await waitFor(() => expect(snapOffset()).toBe(UP_HALF_SNAP_OFFSET));
  });

  test("dragging an up sheet away from its edge opens it to the full snap point", async () => {
    const changes: unknown[] = [];
    await open({
      ...halfOpen("up"),
      onSnapPointChange: (point: unknown) => changes.push(point),
    });
    await waitFor(() => expect(snapOffset()).toBe(UP_HALF_SNAP_OFFSET));
    await drag([40, 120, 240, 320]);
    await waitFor(() => expect(snapOffset()).toBe("0px"));
    expect(changes).toEqual([1]);
    expect(popup().hasAttribute("data-open")).toBe(true);
  });

  test("dragging an up sheet towards its edge from half height dismisses it", async () => {
    await open(halfOpen("up"));
    await waitFor(() => expect(snapOffset()).toBe(UP_HALF_SNAP_OFFSET));
    await drag([-40, -120, -240, -360]);
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Filters" })).toBeNull(),
    );
  });
});
