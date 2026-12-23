import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { Markdown } from "../src/markdown";

afterEach(cleanup);

const RENDER_SLOWDOWN = 10;
const NOISE_FLOOR_MS = 100;
const SMALL_TABLE = "| a | b |\n| - | - |\n| 1 | 2 |";

function wideTable(columns: number, rows: number, prefix = ""): string {
  const header = `${prefix}${"|a".repeat(columns)}|\n`;
  const delimiter = `${prefix}${"|-".repeat(columns)}|\n`;
  return header + delimiter + `${prefix}|1\n`.repeat(rows);
}

function timed(run: () => void): number {
  const started = performance.now();
  run();
  return performance.now() - started;
}

describe("Markdown and table cells", () => {
  test("a small table still renders as a table", () => {
    const { container } = render(<Markdown text={SMALL_TABLE} />);
    expect(container.querySelector("table")).not.toBeNull();
  });

  test("maxTableCells below a table's cells renders plain text", () => {
    const { container } = render(
      <Markdown text={SMALL_TABLE} limits={{ maxTableCells: 3 }} />,
    );
    expect(container.querySelector("table")).toBeNull();
    expect(container.textContent).toContain("| - | - |");
  });

  // 10 KB of this took 20 s to render before rows were costed per cell.
  for (const prefix of ["", "> "]) {
    test(`a wide table${prefix ? " in a quote" : ""} renders as plain text, quickly`, () => {
      const wide = wideTable(1_000, 2_000, prefix);
      const plainText = "a ".repeat(wide.length / 2);
      const plain = timed(() => render(<Markdown text={plainText} />));
      cleanup();
      let tables = 0;
      const measured = timed(() => {
        const { container } = render(<Markdown text={wide} />);
        tables = container.querySelectorAll("table").length;
      });
      expect(tables).toBe(0);
      const budget = Math.max(plain * RENDER_SLOWDOWN, NOISE_FLOOR_MS);
      expect(measured).toBeLessThan(budget);
    });
  }
});
