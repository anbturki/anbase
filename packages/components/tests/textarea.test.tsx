import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { textareaSizeVariantMap } from "../src/lib/variants";
import { Textarea } from "../src/textarea";

afterEach(cleanup);

describe("Textarea", () => {
  test("outline/md/lg is the default variant combination", () => {
    render(<Textarea placeholder="bio" />);
    const textarea = screen.getByPlaceholderText("bio");
    expect(textarea.className).toInclude("border-input");
    expect(textarea.className).toInclude(textareaSizeVariantMap().md);
    expect(textarea.className).toInclude("rounded-lg");
  });

  test("filled/lg/sm renders the exact expected classes", () => {
    render(
      <Textarea placeholder="bio" variant="filled" size="lg" rounded="sm" />,
    );
    const textarea = screen.getByPlaceholderText("bio");
    expect(textarea.className).toInclude("bg-muted");
    expect(textarea.className).toInclude(textareaSizeVariantMap().lg);
    expect(textarea.className).toInclude("rounded-sm");
  });
});
