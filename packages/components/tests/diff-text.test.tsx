import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { DiffText } from "../src/diff-text";

afterEach(cleanup);

describe("DiffText", () => {
  test("renders removed words in del and added words in ins", () => {
    const { container } = render(
      <DiffText before="the fox jumps" after="the fox sleeps" />,
    );
    expect(container.querySelector("del")?.textContent).toBe("jumps");
    expect(container.querySelector("ins")?.textContent).toBe("sleeps");
    expect(container.textContent).toBe("the fox jumpssleeps");
  });

  test("identical text renders no del or ins", () => {
    const { container } = render(<DiffText before="same" after="same" />);
    expect(container.querySelector("del")).toBeNull();
    expect(container.querySelector("ins")).toBeNull();
    expect(container.textContent).toBe("same");
  });

  test("colors del and ins with destructive and success tokens", () => {
    const { container } = render(<DiffText before="a" after="b" />);
    expect(container.querySelector("del")?.className).toContain(
      "text-destructive",
    );
    expect(container.querySelector("ins")?.className).toContain("text-success");
  });
});
