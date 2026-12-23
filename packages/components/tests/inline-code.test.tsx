import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { InlineCode } from "../src/inline-code";

afterEach(cleanup);

describe("InlineCode", () => {
  test("renders a code element with mono muted styling", () => {
    render(<InlineCode>bun test</InlineCode>);
    const code = screen.getByText("bun test");
    expect(code.tagName).toBe("CODE");
    expect(code.className).toContain("font-mono");
    expect(code.className).toContain("bg-muted");
  });

  test("forwards native code props and merges className", () => {
    render(
      <InlineCode title="cmd" className="text-primary">
        x
      </InlineCode>,
    );
    const code = screen.getByText("x");
    expect(code.getAttribute("title")).toBe("cmd");
    expect(code.className).toContain("text-primary");
  });
});
