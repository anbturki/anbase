import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { Avatar, AvatarFallback } from "../src/avatar";

afterEach(cleanup);

describe("Avatar", () => {
  test("renders its fallback content inside a rounded root", () => {
    const { container } = render(
      <Avatar>
        <AvatarFallback>AB</AvatarFallback>
      </Avatar>,
    );
    const root = container.firstElementChild as HTMLElement;
    expect(root.className).toInclude("rounded-full");
    expect(screen.getByText("AB")).toBeTruthy();
  });

  test("size changes the rendered classes", () => {
    const { container: small } = render(
      <Avatar size="sm">
        <AvatarFallback>AB</AvatarFallback>
      </Avatar>,
    );
    const { container: large } = render(
      <Avatar size="lg">
        <AvatarFallback>CD</AvatarFallback>
      </Avatar>,
    );
    const smallRoot = small.firstElementChild as HTMLElement;
    const largeRoot = large.firstElementChild as HTMLElement;
    expect(smallRoot.className).not.toBe(largeRoot.className);
  });
});
