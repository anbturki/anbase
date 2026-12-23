import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { createRef } from "react";
import { Slot, Slottable } from "../src/index";

afterEach(cleanup);

describe("Slot", () => {
  test("renders the child element with no extra wrapper", () => {
    const { container } = render(
      <Slot>
        <button type="button">Click</button>
      </Slot>,
    );

    expect(container.children.length).toBe(1);
    expect(container.firstElementChild?.tagName).toBe("BUTTON");
  });

  test("forwards a ref to the child element", () => {
    const ref = createRef<HTMLButtonElement>();
    render(
      <Slot ref={ref}>
        <button type="button">Click</button>
      </Slot>,
    );

    expect(ref.current).toBeInstanceOf(HTMLButtonElement);
  });

  test("merges props onto the child element", () => {
    const { container } = render(
      <Slot data-testid="slot-child">
        <button type="button">Click</button>
      </Slot>,
    );

    expect(container.querySelector("[data-testid='slot-child']")).not.toBe(
      null,
    );
  });

  test("Slottable puts siblings inside the slotted child, around its own content", () => {
    const { container } = render(
      <Slot className="slotted">
        <Slottable child={<a href="/x">Label</a>}>
          {(content) => (
            <>
              <i data-testid="icon" />
              <span>{content}</span>
            </>
          )}
        </Slottable>
      </Slot>,
    );

    const link = container.firstElementChild;
    expect(link?.tagName).toBe("A");
    expect(link?.className).toBe("slotted");
    expect(link?.innerHTML).toBe(
      '<i data-testid="icon"></i><span>Label</span>',
    );
  });
});
