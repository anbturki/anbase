import { afterEach, describe, expect, test } from "bun:test";
import {
  BUTTON_PADDING_CLASSES,
  CONTROL_HEIGHT_CLASSES,
  CONTROL_SQUARE_CLASSES,
} from "@anbase/ui";
import { cleanup, render, screen } from "@testing-library/react";
import { Button } from "../src/button";
import { CONTROL_ICON_CLASSES } from "../src/lib/variants";

afterEach(cleanup);

describe("Button", () => {
  test("solid/md/lg is the default variant combination", () => {
    render(<Button>Click me</Button>);
    const button = screen.getByRole("button", { name: "Click me" });
    expect(button.className).toInclude("bg-primary");
    expect(button.className).toInclude("text-primary-foreground");
    expect(button.className).toInclude(CONTROL_HEIGHT_CLASSES.md);
    expect(button.className).toInclude("rounded-lg");
  });

  test("outline/sm/full renders the exact expected classes", () => {
    render(
      <Button variant="outline" size="sm" rounded="full">
        Click me
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Click me" });
    expect(button.className).toInclude("border");
    expect(button.className).toInclude("border-(--button-outline-border)");
    expect(button.className).toInclude(CONTROL_HEIGHT_CLASSES.sm);
    expect(button.className).toInclude(BUTTON_PADDING_CLASSES.sm);
    expect(button.className).toInclude("rounded-full");
    expect(button.className).not.toInclude("bg-primary");
  });

  test("destructive/icon/none renders the exact expected classes", () => {
    render(
      <Button variant="destructive" size="icon" rounded="none">
        X
      </Button>,
    );
    const button = screen.getByRole("button", { name: "X" });
    expect(button.className).toInclude("bg-destructive");
    expect(button.className).toInclude("text-destructive-foreground");
    expect(button.className).toInclude(CONTROL_SQUARE_CLASSES.md);
    expect(button.className).toInclude("rounded-none");
  });

  test("icon sizes size a bare icon to the control's icon step", () => {
    for (const [size, step] of [
      ["icon-xs", "xs"],
      ["icon-sm", "sm"],
      ["icon", "md"],
      ["icon-lg", "lg"],
    ] as const) {
      const { unmount } = render(<Button size={size}>X</Button>);
      expect(screen.getByRole("button", { name: "X" }).className).toInclude(
        CONTROL_ICON_CLASSES[step],
      );
      unmount();
    }
  });

  test("xs renders the denser-than-sm control height and padding", () => {
    render(
      <Button size="xs" data-testid="button">
        Click me
      </Button>,
    );
    const button = screen.getByTestId("button");
    expect(button.className).toInclude(CONTROL_HEIGHT_CLASSES.xs);
    expect(button.className).toInclude(BUTTON_PADDING_CLASSES.xs);
  });

  test("icon-xs/icon-sm/icon-lg render a fixed square sized off the matching step", () => {
    render(
      <Button size="icon-xs" data-testid="icon-xs">
        X
      </Button>,
    );
    expect(screen.getByTestId("icon-xs").className).toInclude(
      CONTROL_SQUARE_CLASSES.xs,
    );

    render(
      <Button size="icon-sm" data-testid="icon-sm">
        X
      </Button>,
    );
    expect(screen.getByTestId("icon-sm").className).toInclude(
      CONTROL_SQUARE_CLASSES.sm,
    );

    render(
      <Button size="icon-lg" data-testid="icon-lg">
        X
      </Button>,
    );
    expect(screen.getByTestId("icon-lg").className).toInclude(
      CONTROL_SQUARE_CLASSES.lg,
    );
  });

  test("asChild renders the child element instead of a button", () => {
    render(
      <Button asChild>
        <a href="/somewhere">Go</a>
      </Button>,
    );
    const link = screen.getByRole("link", { name: "Go" });
    expect(link.tagName).toBe("A");
    expect(link.className).toInclude("bg-primary");
  });

  test("renders data-slot=button, also through asChild", () => {
    render(
      <>
        <Button>Plain</Button>
        <Button asChild>
          <a href="/x">Linked</a>
        </Button>
      </>,
    );
    expect(
      screen.getByRole("button", { name: "Plain" }).getAttribute("data-slot"),
    ).toBe("button");
    expect(
      screen.getByRole("link", { name: "Linked" }).getAttribute("data-slot"),
    ).toBe("button");
  });

  test("surface variants read the sheen and shadow tokens", () => {
    for (const variant of [
      "solid",
      "outline",
      "secondary",
      "destructive",
    ] as const) {
      const { unmount } = render(<Button variant={variant}>X</Button>);
      const className = screen.getByRole("button", { name: "X" }).className;
      expect(className).toInclude("bg-(image:--button-sheen)");
      expect(className).toInclude("shadow-(--button-shadow)");
      unmount();
    }
  });

  test("ghost and link have no surface, so never read sheen or shadow", () => {
    for (const variant of ["ghost", "link"] as const) {
      const { unmount } = render(<Button variant={variant}>X</Button>);
      const className = screen.getByRole("button", { name: "X" }).className;
      expect(className).not.toInclude("--button-sheen");
      expect(className).not.toInclude("--button-shadow");
      unmount();
    }
  });

  test("outline reads its fill and border colour from tokens", () => {
    render(<Button variant="outline">X</Button>);
    const className = screen.getByRole("button", { name: "X" }).className;
    expect(className).toInclude("bg-(--button-outline-bg)");
    expect(className).toInclude("border-(--button-outline-border)");
    expect(className).toInclude("border-(length:--border-width)");
    expect(className).not.toInclude("bg-background");
    expect(className).not.toInclude("border-input");
  });

  test("the transition covers box-shadow alongside the colours", () => {
    render(<Button>X</Button>);
    const className = screen.getByRole("button", { name: "X" }).className;
    expect(className).toInclude(
      "transition-[color,background-color,border-color,outline-color,text-decoration-color,fill,stroke,box-shadow]",
    );
    expect(className).not.toInclude("transition-colors");
  });

  test("a caller's shadow class replaces the token shadow", () => {
    render(<Button className="shadow-none">X</Button>);
    const className = screen.getByRole("button", { name: "X" }).className;
    expect(className).toInclude("shadow-none");
    expect(className).not.toInclude("shadow-(--button-shadow)");
    expect(className).toInclude("bg-primary");
  });
});
