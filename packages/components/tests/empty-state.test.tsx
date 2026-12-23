import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { Inbox } from "lucide-react";
import { EmptyState } from "../src/empty-state";

afterEach(cleanup);

describe("EmptyState", () => {
  test("renders the title", () => {
    render(<EmptyState title="No results" />);
    expect(screen.getByText("No results")).toBeTruthy();
  });

  test("renders description, icon, action, and footer when given", () => {
    render(
      <EmptyState
        title="No results"
        description="Try a different search."
        icon={Inbox}
        action={<button type="button">Clear filters</button>}
        footer={<span>Need help?</span>}
      />,
    );
    expect(screen.getByText("Try a different search.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Clear filters" })).toBeTruthy();
    expect(screen.getByText("Need help?")).toBeTruthy();
  });

  test("omits description/action/footer when not given", () => {
    render(<EmptyState title="No results" />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  test("accepts any component taking className as the icon", () => {
    function Glyph({ className }: { className?: string }) {
      return <svg data-testid="glyph" className={className} />;
    }
    render(<EmptyState title="No results" icon={Glyph} />);
    expect(screen.getByTestId("glyph").getAttribute("class")).toBe("size-5");
  });

  test("illustration renders instead of the icon", () => {
    function Glyph({ className }: { className?: string }) {
      return <svg data-testid="glyph" className={className} />;
    }
    render(
      <EmptyState
        title="No results"
        icon={Glyph}
        illustration={<img alt="Empty inbox" src="/empty.svg" />}
      />,
    );
    expect(screen.getByRole("img", { name: "Empty inbox" })).toBeTruthy();
    expect(screen.queryByTestId("glyph")).toBeNull();
  });
});
