import { afterEach, describe, expect, test } from "bun:test";
import { CONTROL_HEIGHT_CLASSES } from "@anbase/ui";
import { cleanup, render, screen } from "@testing-library/react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../src/select";

afterEach(cleanup);

describe("SelectTrigger", () => {
  test("outline/md/lg is the default variant combination", () => {
    render(
      <Select>
        <SelectTrigger>
          <SelectValue placeholder="Pick one" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="one">One</SelectItem>
        </SelectContent>
      </Select>,
    );
    const trigger = screen.getByRole("combobox");
    expect(trigger.className).toInclude("border-input");
    expect(trigger.className).toInclude(CONTROL_HEIGHT_CLASSES.md);
    expect(trigger.className).toInclude("rounded-lg");
  });

  test("filled/sm/full renders the exact expected classes", () => {
    render(
      <Select>
        <SelectTrigger variant="filled" size="sm" rounded="full">
          <SelectValue placeholder="Pick one" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="one">One</SelectItem>
        </SelectContent>
      </Select>,
    );
    const trigger = screen.getByRole("combobox");
    expect(trigger.className).toInclude("bg-muted");
    expect(trigger.className).toInclude(CONTROL_HEIGHT_CLASSES.sm);
    expect(trigger.className).toInclude("rounded-full");
  });

  test("shows the chevron icon", () => {
    const { container } = render(
      <Select>
        <SelectTrigger>
          <SelectValue placeholder="Pick one" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="one">One</SelectItem>
        </SelectContent>
      </Select>,
    );
    expect(container.querySelector("svg.lucide-chevron-down")).toBeTruthy();
  });
});
