import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { Check, Loader } from "lucide-react";
import { Timeline, TimelineItem } from "../src/timeline";

afterEach(cleanup);

describe("Timeline", () => {
  test("renders an ordered list with one item per entry", () => {
    render(
      <Timeline>
        <TimelineItem glyph={Check} title="Attempt 1" />
        <TimelineItem glyph={Check} title="Attempt 2" />
      </Timeline>,
    );
    expect(screen.getByRole("list").tagName).toBe("OL");
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });

  test("renders title, badge, at, and note", () => {
    render(
      <Timeline>
        <TimelineItem
          glyph={Check}
          title="Delivered"
          badge={<span>200</span>}
          at={<time>12:00</time>}
          note="Took 120ms"
        />
      </Timeline>,
    );
    expect(screen.getByText("Delivered")).toBeTruthy();
    expect(screen.getByText("200")).toBeTruthy();
    expect(screen.getByText("12:00").parentElement?.className).toContain(
      "ml-auto",
    );
    expect(screen.getByText("Took 120ms")).toBeTruthy();
  });

  test("omits the note and at slots when not given", () => {
    const { container } = render(
      <Timeline>
        <TimelineItem glyph={Check} title="Only title" />
      </Timeline>,
    );
    expect(container.querySelector("p")).toBeNull();
    expect(container.querySelector(".ml-auto")).toBeNull();
  });

  test("applies the tone className to the glyph circle", () => {
    const { container } = render(
      <Timeline>
        <TimelineItem
          glyph={Check}
          tone="bg-success/15 text-success"
          title="Ok"
        />
      </Timeline>,
    );
    const glyph = container.querySelector("[data-slot=timeline-glyph]");
    expect(glyph?.className).toContain("bg-success/15 text-success");
    expect(glyph?.className).toContain("rounded-full");
  });

  test("spin animates the glyph and respects reduced motion", () => {
    const { container } = render(
      <Timeline>
        <TimelineItem glyph={Loader} spin title="Retrying" />
        <TimelineItem glyph={Check} title="Done" />
      </Timeline>,
    );
    const [spinning, still] = Array.from(container.querySelectorAll("svg"));
    expect(spinning?.getAttribute("class")).toContain("animate-spin");
    expect(spinning?.getAttribute("class")).toContain(
      "motion-reduce:animate-none",
    );
    expect(still?.getAttribute("class")).not.toContain("animate-spin");
  });

  test("the connector hides on the last item", () => {
    const { container } = render(
      <Timeline>
        <TimelineItem glyph={Check} title="One" />
      </Timeline>,
    );
    const item = screen.getByRole("listitem");
    const connector = container.querySelector("[data-slot=timeline-connector]");
    expect(item.className).toContain("group");
    expect(connector?.className).toContain("group-last:hidden");
  });
});
