import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { Settings } from "lucide-react";
import { SectionHeader } from "../src/section-header";

afterEach(cleanup);

describe("SectionHeader", () => {
  test("renders the title", () => {
    render(<SectionHeader icon={Settings} title="Preferences" />);
    expect(screen.getByText("Preferences")).toBeTruthy();
  });

  test("renders an action when given", () => {
    render(
      <SectionHeader
        icon={Settings}
        title="Preferences"
        action={<button type="button">Edit</button>}
      />,
    );
    expect(screen.getByRole("button", { name: "Edit" })).toBeTruthy();
  });
});

describe("SectionHeader without an icon", () => {
  test("renders the icon when given", () => {
    render(<SectionHeader icon={Settings} title="Preferences" />);
    expect(
      screen.getByRole("heading", { name: "Preferences" }).querySelector("svg"),
    ).not.toBeNull();
  });

  test("renders only the title, with no empty icon slot", () => {
    render(<SectionHeader title="Preferences" />);
    const heading = screen.getByRole("heading", { name: "Preferences" });
    expect(heading.querySelector("svg")).toBeNull();
    expect(heading.childElementCount).toBe(0);
  });
});
