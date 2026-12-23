import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import {
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogRoot,
  DialogTitle,
  DialogTrigger,
} from "../src/dialog";

afterEach(cleanup);

describe("DialogContent", () => {
  test("renders centered with a close button when open", () => {
    render(
      <DialogRoot defaultOpen>
        <DialogTrigger>Open</DialogTrigger>
        <DialogContent>
          <DialogTitle>Title</DialogTitle>
        </DialogContent>
      </DialogRoot>,
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog.className).toInclude("left-1/2");
    expect(dialog.className).toInclude("top-1/2");
    expect(dialog.className).toInclude("rounded-lg");
    expect(dialog.className).toInclude("bg-popover");
    expect(dialog.className).toInclude("text-popover-foreground");
    expect(dialog.className).not.toInclude("bg-background");
    expect(screen.getByText("Close")).toBeTruthy();
  });

  test("the close button sits at the close offset token, each side overridable", () => {
    render(
      <DialogRoot defaultOpen>
        <DialogContent>
          <DialogTitle>Title</DialogTitle>
        </DialogContent>
      </DialogRoot>,
    );
    const close = screen.getByText("Close").closest("button");
    const classes = close?.className.split(" ") ?? [];
    expect(classes).toContain(
      "top-[var(--dialog-close-top,var(--dialog-close-offset))]",
    );
    expect(classes).toContain(
      "right-[var(--dialog-close-right,var(--dialog-close-offset))]",
    );
    expect(classes).not.toContain("top-4");
    expect(classes).not.toContain("right-4");
    const icon = close?.querySelector("svg");
    expect(icon?.getAttribute("class")?.split(" ")).toEqual([
      "lucide",
      "lucide-x",
      "size-[var(--dialog-close-icon-size,calc(var(--spacing)*4))]",
    ]);
  });

  test("overlay defaults to the overlay token", () => {
    const { baseElement } = render(
      <DialogRoot defaultOpen>
        <DialogContent>
          <DialogTitle>Title</DialogTitle>
        </DialogContent>
      </DialogRoot>,
    );

    const overlay = baseElement.querySelector(".fixed.inset-0") as HTMLElement;
    expect(overlay.className).toInclude("bg-overlay/80");
  });

  test("overlayClassName reaches the overlay and overrides its default background", () => {
    const { baseElement } = render(
      <DialogRoot defaultOpen>
        <DialogContent overlayClassName="bg-black/90">
          <DialogTitle>Title</DialogTitle>
        </DialogContent>
      </DialogRoot>,
    );

    const overlay = baseElement.querySelector(".fixed.inset-0") as HTMLElement;
    expect(overlay.className).toInclude("bg-black/90");
    expect(overlay.className).not.toInclude("bg-overlay/80");
  });
});

describe("DialogContent showCloseButton and maxHeight", () => {
  test("showCloseButton={false} omits the built-in close button", () => {
    render(
      <DialogRoot defaultOpen>
        <DialogContent showCloseButton={false}>
          <DialogTitle>Title</DialogTitle>
        </DialogContent>
      </DialogRoot>,
    );
    expect(screen.queryByText("Close")).toBeNull();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  test("without maxHeight, children render directly with no scroll body or inline max-height", () => {
    render(
      <DialogRoot defaultOpen>
        <DialogContent>
          <DialogTitle>Title</DialogTitle>
        </DialogContent>
      </DialogRoot>,
    );
    const dialog = screen.getByRole("dialog");
    expect(dialog.querySelector('[data-slot="dialog-body"]')).toBeNull();
    expect(dialog.style.maxHeight).toBe("");
    expect(dialog.className).toInclude("grid");
    expect(dialog.className).not.toInclude("overflow-hidden");
  });

  test("maxHeight caps the content via inline style and scrolls the children in a body", () => {
    render(
      <DialogRoot defaultOpen>
        <DialogContent maxHeight="32rem" style={{ minWidth: "10rem" }}>
          <DialogTitle>Title</DialogTitle>
        </DialogContent>
      </DialogRoot>,
    );
    const dialog = screen.getByRole("dialog");
    expect(dialog.style.maxHeight).toBe("32rem");
    expect(dialog.style.minWidth).toBe("10rem");
    expect(dialog.className).toInclude("flex-col");
    expect(dialog.className).toInclude("overflow-hidden");
    expect(dialog.className.split(" ")).not.toContain("grid");

    const body = dialog.querySelector(
      '[data-slot="dialog-body"]',
    ) as HTMLElement;
    expect(body.className).toInclude("min-h-0");
    expect(body.className).toInclude("overflow-y-auto");
    expect(body.contains(screen.getByText("Title"))).toBe(true);
    expect(body.contains(screen.getByText("Close"))).toBe(false);
  });

  test("content and body share one padding token, so the body bleeds exactly to the edges", () => {
    render(
      <DialogRoot defaultOpen>
        <DialogContent maxHeight="32rem">
          <DialogTitle>Title</DialogTitle>
        </DialogContent>
      </DialogRoot>,
    );
    const dialog = screen.getByRole("dialog");
    expect(dialog.className.split(" ")).toContain("p-(--dialog-padding)");
    const body = dialog.querySelector(
      '[data-slot="dialog-body"]',
    ) as HTMLElement;
    const bodyClasses = body.className.split(" ");
    expect(bodyClasses).toContain("-mx-(--dialog-padding)");
    expect(bodyClasses).toContain("px-(--dialog-padding)");
  });
});

describe("DialogHeader and DialogFooter", () => {
  test("render with the shared header/footer layout classes", () => {
    render(
      <DialogHeader data-testid="header">
        <DialogFooter data-testid="footer" />
      </DialogHeader>,
    );

    const header = screen.getByTestId("header");
    expect(header.className).toInclude("flex");
    expect(header.className).toInclude("flex-col");
    expect(header.getAttribute("data-slot")).toBe("dialog-header");

    const footer = screen.getByTestId("footer");
    expect(footer.className).toInclude("flex-col-reverse");
    expect(footer.className).toInclude("sm:flex-row");
    expect(footer.getAttribute("data-slot")).toBe("dialog-footer");
  });

  test("accept a caller className alongside the default layout", () => {
    render(<DialogHeader data-testid="header" className="mb-4" />);
    const header = screen.getByTestId("header");
    expect(header.className).toInclude("mb-4");
    expect(header.className).toInclude("flex-col");
  });
});

describe("DialogBody", () => {
  test("under maxHeight, only the body scrolls and the header/footer stay outside it", () => {
    render(
      <DialogRoot defaultOpen>
        <DialogContent maxHeight="32rem">
          <DialogHeader>
            <DialogTitle>Title</DialogTitle>
          </DialogHeader>
          <DialogBody>Long content</DialogBody>
          <DialogFooter>Actions</DialogFooter>
        </DialogContent>
      </DialogRoot>,
    );
    const dialog = screen.getByRole("dialog");
    const bodies = dialog.querySelectorAll('[data-slot="dialog-body"]');
    expect(bodies.length).toBe(1);
    const body = bodies[0] as HTMLElement;
    expect(body.parentElement).toBe(dialog);
    expect(body.className).toInclude("min-h-0");
    expect(body.className).toInclude("flex-1");
    expect(body.className).toInclude("overflow-y-auto");
    expect(body.textContent).toBe("Long content");

    const header = dialog.querySelector('[data-slot="dialog-header"]');
    const footer = dialog.querySelector('[data-slot="dialog-footer"]');
    expect(header?.parentElement).toBe(dialog);
    expect(footer?.parentElement).toBe(dialog);
    expect(body.contains(header)).toBe(false);
    expect(body.contains(footer)).toBe(false);
    expect(dialog.className).toInclude("flex-col");
    expect(dialog.className).toInclude("overflow-hidden");
  });

  test("without a DialogBody, maxHeight still wraps every child in the implicit body", () => {
    render(
      <DialogRoot defaultOpen>
        <DialogContent maxHeight="32rem">
          <DialogHeader>
            <DialogTitle>Title</DialogTitle>
          </DialogHeader>
          <DialogFooter>Actions</DialogFooter>
        </DialogContent>
      </DialogRoot>,
    );
    const dialog = screen.getByRole("dialog");
    const body = dialog.querySelector(
      '[data-slot="dialog-body"]',
    ) as HTMLElement;
    expect(body.parentElement).toBe(dialog);
    expect(
      body.contains(dialog.querySelector('[data-slot="dialog-header"]')),
    ).toBe(true);
    expect(
      body.contains(dialog.querySelector('[data-slot="dialog-footer"]')),
    ).toBe(true);
  });

  test("accepts a caller className and renders without maxHeight too", () => {
    render(
      <DialogRoot defaultOpen>
        <DialogContent>
          <DialogTitle>Title</DialogTitle>
          <DialogBody className="py-2">Content</DialogBody>
        </DialogContent>
      </DialogRoot>,
    );
    const body = screen.getByText("Content");
    expect(body.getAttribute("data-slot")).toBe("dialog-body");
    expect(body.className).toInclude("py-2");
    expect(body.parentElement).toBe(screen.getByRole("dialog"));
  });

  test("scrollable={false} keeps the body filling the space but drops its own scroll", () => {
    render(
      <DialogRoot defaultOpen>
        <DialogContent maxHeight="32rem">
          <DialogTitle>Title</DialogTitle>
          <DialogBody scrollable={false}>Content</DialogBody>
        </DialogContent>
      </DialogRoot>,
    );
    const body = screen.getByText("Content");
    expect(body.className).not.toInclude("overflow-y-auto");
    expect(body.className).toInclude("min-h-0");
    expect(body.className).toInclude("flex-1");
    expect(body.parentElement).toBe(screen.getByRole("dialog"));
  });
});
