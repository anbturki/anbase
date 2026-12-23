import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { RadioGroup, RadioGroupItem } from "../src/radio-group";

afterEach(cleanup);

describe("RadioGroup", () => {
  test("renders a radio per item, defaultValue checks the matching one", () => {
    render(
      <RadioGroup defaultValue="b" aria-label="plan">
        <RadioGroupItem value="a" aria-label="Free" />
        <RadioGroupItem value="b" aria-label="Pro" />
      </RadioGroup>,
    );
    const pro = screen.getByRole("radio", { name: "Pro" });
    const free = screen.getByRole("radio", { name: "Free" });
    expect(pro.getAttribute("data-state")).toBe("checked");
    expect(free.getAttribute("data-state")).toBe("unchecked");
  });
});
