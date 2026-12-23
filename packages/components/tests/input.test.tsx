import { afterEach, describe, expect, test } from "bun:test";
import { CONTROL_HEIGHT_CLASSES, FIELD_PADDING_CLASSES } from "@anbase/ui";
import { cleanup, render, screen } from "@testing-library/react";
import { Input } from "../src/input";

afterEach(cleanup);

describe("Input", () => {
  test("outline/md/lg is the default variant combination", () => {
    render(<Input placeholder="email" />);
    const input = screen.getByPlaceholderText("email");
    expect(input.className).toInclude("border-input");
    expect(input.className).toInclude("bg-(--input-bg)");
    expect(input.className).toInclude(CONTROL_HEIGHT_CLASSES.md);
    expect(input.className).toInclude("rounded-lg");
  });

  test("filled/sm/md renders the exact expected classes", () => {
    render(
      <Input placeholder="email" variant="filled" size="sm" rounded="md" />,
    );
    const input = screen.getByPlaceholderText("email");
    expect(input.className).toInclude("bg-muted");
    expect(input.className).toInclude("border-transparent");
    expect(input.className).toInclude(CONTROL_HEIGHT_CLASSES.sm);
    expect(input.className).toInclude(FIELD_PADDING_CLASSES.sm);
    expect(input.className).toInclude("rounded-md");
    expect(input.className).not.toInclude("border-input");
  });

  test("ghost/lg/full renders the exact expected classes", () => {
    render(
      <Input placeholder="email" variant="ghost" size="lg" rounded="full" />,
    );
    const input = screen.getByPlaceholderText("email");
    expect(input.className).toInclude("hover:bg-accent");
    expect(input.className).toInclude(CONTROL_HEIGHT_CLASSES.lg);
    expect(input.className).toInclude(FIELD_PADDING_CLASSES.lg);
    expect(input.className).toInclude("rounded-full");
  });

  test("defaults to type=text", () => {
    render(<Input placeholder="email" />);
    const input = screen.getByPlaceholderText("email") as HTMLInputElement;
    expect(input.type).toBe("text");
  });
});
