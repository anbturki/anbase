import { describe, expect, test } from "bun:test";
import { renderToString } from "react-dom/server";
import { Streamdown } from "streamdown";
import { Markdown } from "../src/markdown";
import { createTableRegistry } from "../src/markdown/table-index";

const FEW_BLOCKS = 10_000;
const MANY_BLOCKS = 4 * FEW_BLOCKS;
const LINEAR_SLOWDOWN = 8;
const ENTER_NOISE_FLOOR_MS = 50;
const RENDERED_BLOCKS = 50_000;
const RENDER_SLOWDOWN = 2;
const RENDER_TIMEOUT_MS = 120_000;

function timed(run: () => void): number {
  const started = performance.now();
  run();
  return performance.now() - started;
}

function enterInOrder(blocks: number): void {
  const registry = createTableRegistry();
  for (let block = 0; block < blocks; block++) {
    registry.enterBlock(block, "a");
    registry.indexInBlock(block, `table-${block}`);
  }
}

describe("table registry", () => {
  test("counts the tables of earlier blocks, 0-based within a block", () => {
    const registry = createTableRegistry();
    expect(registry.enterBlock(0, "two tables")).toBe(0);
    expect(registry.indexInBlock(0, "x")).toBe(0);
    expect(registry.indexInBlock(0, "y")).toBe(1);
    expect(registry.indexInBlock(0, "x")).toBe(0);
    expect(registry.enterBlock(1, "text")).toBe(2);
    expect(registry.enterBlock(2, "one table")).toBe(2);
    expect(registry.indexInBlock(2, "z")).toBe(0);
    expect(registry.enterBlock(3, "tail")).toBe(3);
  });

  test("re-entering with the same content keeps the numbers", () => {
    const registry = createTableRegistry();
    registry.enterBlock(0, "t");
    registry.indexInBlock(0, "x");
    registry.enterBlock(1, "t");
    registry.indexInBlock(1, "y");
    expect(registry.enterBlock(0, "t")).toBe(0);
    expect(registry.enterBlock(1, "t")).toBe(1);
    expect(registry.indexInBlock(1, "y")).toBe(0);
    expect(registry.enterBlock(2, "t")).toBe(2);
  });

  test("changed content in an earlier block frees its tables", () => {
    const registry = createTableRegistry();
    registry.enterBlock(0, "table");
    registry.indexInBlock(0, "x");
    registry.enterBlock(1, "table");
    registry.indexInBlock(1, "y");
    expect(registry.enterBlock(2, "tail")).toBe(2);
    expect(registry.enterBlock(0, "plain")).toBe(0);
    expect(registry.enterBlock(2, "tail")).toBe(1);
    registry.indexInBlock(0, "w");
    expect(registry.enterBlock(1, "table")).toBe(1);
    expect(registry.enterBlock(2, "tail")).toBe(2);
  });

  test("a block entered out of order still counts only earlier blocks", () => {
    const registry = createTableRegistry();
    registry.enterBlock(5, "t");
    registry.indexInBlock(5, "late");
    expect(registry.enterBlock(2, "t")).toBe(0);
    registry.indexInBlock(2, "early");
    expect(registry.enterBlock(6, "t")).toBe(2);
    expect(registry.enterBlock(5, "t")).toBe(1);
  });

  test("entering blocks in order is linear in the number of blocks", () => {
    enterInOrder(FEW_BLOCKS);
    const few = timed(() => enterInOrder(FEW_BLOCKS));
    const many = timed(() => enterInOrder(MANY_BLOCKS));
    const budget = Math.max(few * LINEAR_SLOWDOWN, ENTER_NOISE_FLOOR_MS);
    expect(many).toBeLessThan(budget);
  });

  test(
    "50k blocks render within a small ratio of plain Streamdown",
    () => {
      const text = "a\n\n".repeat(RENDERED_BLOCKS);
      const plain = timed(() =>
        renderToString(<Streamdown mode="streaming">{text}</Streamdown>),
      );
      const ours = timed(() => renderToString(<Markdown text={text} />));
      expect(ours).toBeLessThan(plain * RENDER_SLOWDOWN);
    },
    RENDER_TIMEOUT_MS,
  );
});
