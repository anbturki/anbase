import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { MetaText } from "../src/meta-text";

afterEach(cleanup);

describe("MetaText", () => {
  test("renders muted mono small text", () => {
    render(<MetaText>run_123</MetaText>);
    const classes = [...screen.getByText("run_123").classList];
    for (const c of [
      "font-mono",
      "text-muted-foreground",
      "text-xs",
      "tabular-nums",
    ]) {
      expect(classes).toContain(c);
    }
  });

  test("merges a caller className and passes attributes through", () => {
    render(
      <MetaText className="text-sm" title="full id">
        run_123
      </MetaText>,
    );
    const el = screen.getByText("run_123");
    expect([...el.classList]).toContain("text-sm");
    expect([...el.classList]).not.toContain("text-xs");
    expect(el.getAttribute("title")).toBe("full id");
  });
});
