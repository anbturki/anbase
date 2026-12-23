import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { ScrollArea } from "../src/scroll-area";

afterEach(cleanup);

describe("ScrollArea", () => {
  test("renders its children inside the viewport", () => {
    render(
      <ScrollArea>
        <div>Row content</div>
      </ScrollArea>,
    );
    expect(screen.getByText("Row content")).toBeTruthy();
  });
});
