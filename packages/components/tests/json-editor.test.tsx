import { afterEach, describe, expect, mock, test } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { JsonEditor } from "../src/json-editor";
import { JSON_TOKEN_COLOR } from "../src/lib/json-highlight";

afterEach(cleanup);

describe("JsonEditor", () => {
  test("renders the value in a labelled textarea", () => {
    render(
      <JsonEditor value='{"a":1}' aria-label="Payload" onChange={() => {}} />,
    );
    const box = screen.getByRole("textbox", { name: "Payload" });
    expect((box as HTMLTextAreaElement).value).toBe('{"a":1}');
  });

  test("highlights the same text with the shared JSON token colors", () => {
    const { container } = render(
      <JsonEditor value='{"a":1}' onChange={() => {}} />,
    );
    const pre = container.querySelector("pre");
    expect(pre?.getAttribute("aria-hidden")).toBe("true");
    expect(pre?.textContent).toBe('{"a":1}');
    const key = Array.from(pre?.querySelectorAll("span") ?? []).find(
      (span) => span.textContent === '"a"',
    );
    expect(key?.style.color).toBe(JSON_TOKEN_COLOR.key);
  });

  test("calls onChange with the next text", () => {
    const onChange = mock((_next: string) => {});
    render(<JsonEditor value="{}" onChange={onChange} aria-label="j" />);
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: '{"b":2}' },
    });
    expect(onChange).toHaveBeenCalledWith('{"b":2}');
  });

  test("readOnly marks the textarea read-only", () => {
    render(<JsonEditor value="{}" readOnly onChange={() => {}} />);
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).readOnly).toBe(
      true,
    );
  });

  test("is editable when onChange is given and readOnly is not", () => {
    render(<JsonEditor value="{}" onChange={() => {}} />);
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).readOnly).toBe(
      false,
    );
  });

  test("invalid sets aria-invalid and a destructive border", () => {
    const { container } = render(
      <JsonEditor value="{" invalid onChange={() => {}} />,
    );
    expect(screen.getByRole("textbox").getAttribute("aria-invalid")).toBe(
      "true",
    );
    expect(container.firstElementChild?.className).toContain(
      "border-destructive",
    );
  });

  test("valid state has no aria-invalid and the default border", () => {
    const { container } = render(<JsonEditor value="{}" onChange={() => {}} />);
    expect(screen.getByRole("textbox").getAttribute("aria-invalid")).toBeNull();
    expect(container.firstElementChild?.className).not.toContain(
      "border-destructive",
    );
  });

  test("minRows sets the textarea rows", () => {
    render(<JsonEditor value="{}" minRows={12} onChange={() => {}} />);
    expect(screen.getByRole("textbox").getAttribute("rows")).toBe("12");
  });

  test("scrolling the textarea scrolls the highlight layer", () => {
    const { container } = render(<JsonEditor value="{}" onChange={() => {}} />);
    const textarea = screen.getByRole("textbox");
    textarea.scrollTop = 40;
    textarea.scrollLeft = 8;
    fireEvent.scroll(textarea);
    const pre = container.querySelector("pre");
    expect(pre?.scrollTop).toBe(40);
    expect(pre?.scrollLeft).toBe(8);
  });
});
