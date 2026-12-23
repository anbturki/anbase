import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import {
  SheetBody,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetRoot,
  SheetTitle,
} from "../src/sheet";

afterEach(cleanup);

describe("SheetContent", () => {
  test("right is the default side", () => {
    render(
      <SheetRoot defaultOpen>
        <SheetContent>
          <SheetTitle>Menu</SheetTitle>
        </SheetContent>
      </SheetRoot>,
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog.className).toInclude("right-0");
    expect(dialog.className).toInclude("border-l");
  });

  test("side=left renders the exact expected classes", () => {
    render(
      <SheetRoot defaultOpen>
        <SheetContent side="left">
          <SheetTitle>Menu</SheetTitle>
        </SheetContent>
      </SheetRoot>,
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog.className).toInclude("left-0");
    expect(dialog.className).toInclude("border-r");
  });

  test("content surface uses the popover token, not background", () => {
    render(
      <SheetRoot defaultOpen>
        <SheetContent>
          <SheetTitle>Menu</SheetTitle>
        </SheetContent>
      </SheetRoot>,
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog.className).toInclude("bg-popover");
    expect(dialog.className).toInclude("text-popover-foreground");
    expect(dialog.className).not.toInclude("bg-background");
  });

  test("overlay defaults to the overlay token", () => {
    const { baseElement } = render(
      <SheetRoot defaultOpen>
        <SheetContent>
          <SheetTitle>Menu</SheetTitle>
        </SheetContent>
      </SheetRoot>,
    );

    const overlay = baseElement.querySelector(".fixed.inset-0") as HTMLElement;
    expect(overlay.className).toInclude("bg-overlay/80");
  });

  test("overlayClassName reaches the overlay and overrides its default background", () => {
    const { baseElement } = render(
      <SheetRoot defaultOpen>
        <SheetContent overlayClassName="bg-black/90">
          <SheetTitle>Menu</SheetTitle>
        </SheetContent>
      </SheetRoot>,
    );

    const overlay = baseElement.querySelector(".fixed.inset-0") as HTMLElement;
    expect(overlay.className).toInclude("bg-black/90");
    expect(overlay.className).not.toInclude("bg-overlay/80");
  });
});

describe("SheetContent showCloseButton and maxHeight", () => {
  test("renders the close button by default", () => {
    render(
      <SheetRoot defaultOpen>
        <SheetContent>
          <SheetTitle>Menu</SheetTitle>
        </SheetContent>
      </SheetRoot>,
    );
    expect(screen.getByText("Close")).toBeTruthy();
    const closeClasses =
      screen.getByText("Close").closest("button")?.className.split(" ") ?? [];
    expect(closeClasses).toContain(
      "top-[var(--sheet-close-top,var(--sheet-close-offset))]",
    );
    expect(closeClasses).toContain(
      "right-[var(--sheet-close-right,var(--sheet-close-offset))]",
    );
    expect(closeClasses).not.toContain("top-4");
    const icon = screen
      .getByText("Close")
      .closest("button")
      ?.querySelector("svg");
    expect(icon?.getAttribute("class")?.split(" ")).toContain(
      "size-[var(--sheet-close-icon-size,calc(var(--spacing)*4))]",
    );
    expect(icon?.getAttribute("class")?.split(" ")).not.toContain("h-4");
    const dialog = screen.getByRole("dialog");
    expect(dialog.querySelector('[data-slot="sheet-body"]')).toBeNull();
    expect(dialog.style.maxHeight).toBe("");
  });

  test("showCloseButton={false} omits the built-in close button", () => {
    render(
      <SheetRoot defaultOpen>
        <SheetContent showCloseButton={false}>
          <SheetTitle>Menu</SheetTitle>
        </SheetContent>
      </SheetRoot>,
    );
    expect(screen.queryByText("Close")).toBeNull();
  });

  test("maxHeight caps the sheet and scrolls the children in a body", () => {
    render(
      <SheetRoot defaultOpen>
        <SheetContent side="bottom" maxHeight="50%">
          <SheetTitle>Menu</SheetTitle>
        </SheetContent>
      </SheetRoot>,
    );
    const dialog = screen.getByRole("dialog");
    expect(dialog.style.maxHeight).toBe("50%");
    expect(dialog.className).toInclude("overflow-hidden");
    expect(dialog.className).toInclude("bottom-0");

    const body = dialog.querySelector(
      '[data-slot="sheet-body"]',
    ) as HTMLElement;
    expect(body.className).toInclude("min-h-0");
    expect(body.className).toInclude("overflow-y-auto");
    expect(body.contains(screen.getByText("Menu"))).toBe(true);
  });

  test("content and body share one padding token, so the body bleeds exactly to the edges", () => {
    render(
      <SheetRoot defaultOpen>
        <SheetContent maxHeight="50%">
          <SheetTitle>Menu</SheetTitle>
        </SheetContent>
      </SheetRoot>,
    );
    const dialog = screen.getByRole("dialog");
    expect(dialog.className.split(" ")).toContain("p-(--sheet-padding)");
    const body = dialog.querySelector(
      '[data-slot="sheet-body"]',
    ) as HTMLElement;
    const bodyClasses = body.className.split(" ");
    expect(bodyClasses).toContain("-mx-(--sheet-padding)");
    expect(bodyClasses).toContain("px-(--sheet-padding)");
  });

  test("className still merges after the side variant", () => {
    render(
      <SheetRoot defaultOpen>
        <SheetContent className="p-2">
          <SheetTitle>Menu</SheetTitle>
        </SheetContent>
      </SheetRoot>,
    );
    const classes = screen.getByRole("dialog").className.split(" ");
    expect(classes).toContain("p-2");
    expect(classes).not.toContain("p-(--sheet-padding)");
  });
});

describe("SheetHeader and SheetFooter", () => {
  test("render with the shared header/footer layout classes", () => {
    render(
      <SheetHeader data-testid="header">
        <SheetFooter data-testid="footer" />
      </SheetHeader>,
    );

    const header = screen.getByTestId("header");
    expect(header.className).toInclude("flex-col");
    expect(header.className.split(" ")).toContain(
      "p-[var(--sheet-header-padding,var(--sheet-section-padding))]",
    );
    expect(header.className.split(" ")).not.toContain("p-4");
    expect(header.className.split(" ")).toContain(
      "gap-[var(--sheet-header-gap,calc(var(--spacing)*1.5))]",
    );
    expect(header.className.split(" ")).not.toContain("gap-1.5");
    expect(header.getAttribute("data-slot")).toBe("sheet-header");

    const footer = screen.getByTestId("footer");
    expect(footer.className).toInclude("mt-auto");
    expect(footer.className.split(" ")).toContain(
      "p-[var(--sheet-footer-padding,var(--sheet-section-padding))]",
    );
    expect(footer.className.split(" ")).not.toContain("p-4");
    expect(footer.className.split(" ")).toContain(
      "gap-[var(--sheet-footer-gap,calc(var(--spacing)*2))]",
    );
    expect(footer.className.split(" ")).not.toContain("gap-2");
    expect(footer.getAttribute("data-slot")).toBe("sheet-footer");
  });
});

describe("SheetBody", () => {
  test("under maxHeight, only the body scrolls and the header/footer stay outside it", () => {
    render(
      <SheetRoot defaultOpen>
        <SheetContent side="bottom" maxHeight="50%">
          <SheetHeader>
            <SheetTitle>Menu</SheetTitle>
          </SheetHeader>
          <SheetBody>Long content</SheetBody>
          <SheetFooter>Actions</SheetFooter>
        </SheetContent>
      </SheetRoot>,
    );
    const dialog = screen.getByRole("dialog");
    const bodies = dialog.querySelectorAll('[data-slot="sheet-body"]');
    expect(bodies.length).toBe(1);
    const body = bodies[0] as HTMLElement;
    expect(body.parentElement).toBe(dialog);
    expect(body.className).toInclude("min-h-0");
    expect(body.className).toInclude("flex-1");
    expect(body.className).toInclude("overflow-y-auto");

    const header = dialog.querySelector('[data-slot="sheet-header"]');
    const footer = dialog.querySelector('[data-slot="sheet-footer"]');
    expect(header?.parentElement).toBe(dialog);
    expect(footer?.parentElement).toBe(dialog);
    expect(body.contains(header)).toBe(false);
    expect(body.contains(footer)).toBe(false);
    expect(dialog.className).toInclude("overflow-hidden");
  });

  test("without a SheetBody, maxHeight still wraps every child in the implicit body", () => {
    render(
      <SheetRoot defaultOpen>
        <SheetContent maxHeight="50%">
          <SheetHeader>
            <SheetTitle>Menu</SheetTitle>
          </SheetHeader>
          <SheetFooter>Actions</SheetFooter>
        </SheetContent>
      </SheetRoot>,
    );
    const dialog = screen.getByRole("dialog");
    const body = dialog.querySelector(
      '[data-slot="sheet-body"]',
    ) as HTMLElement;
    expect(
      body.contains(dialog.querySelector('[data-slot="sheet-header"]')),
    ).toBe(true);
    expect(
      body.contains(dialog.querySelector('[data-slot="sheet-footer"]')),
    ).toBe(true);
  });

  test("scrollable={false} drops the body's own scroll and keeps a caller className", () => {
    render(
      <SheetRoot defaultOpen>
        <SheetContent maxHeight="50%">
          <SheetTitle>Menu</SheetTitle>
          <SheetBody scrollable={false} className="py-2">
            Content
          </SheetBody>
        </SheetContent>
      </SheetRoot>,
    );
    const body = screen.getByText("Content");
    expect(body.className).not.toInclude("overflow-y-auto");
    expect(body.className).toInclude("flex-1");
    expect(body.className).toInclude("py-2");
  });
});
