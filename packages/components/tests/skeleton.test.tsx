import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { Skeleton } from "../src/skeleton";

afterEach(cleanup);

describe("Skeleton", () => {
  test("defaults to a pulsing muted lg-rounded block", () => {
    render(<Skeleton data-testid="skeleton" />);
    const skeleton = screen.getByTestId("skeleton");
    expect(skeleton.className).toInclude("animate-pulse");
    expect(skeleton.className).toInclude("bg-muted");
    expect(skeleton.className).toInclude("rounded-lg");
  });

  test("rounded=full renders the exact expected class", () => {
    render(<Skeleton data-testid="skeleton" rounded="full" />);
    expect(screen.getByTestId("skeleton").className).toInclude("rounded-full");
  });
});
