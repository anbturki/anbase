import { afterEach, describe, expect, mock, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { CopyButton } from "../src/copy-button";

afterEach(cleanup);

const originalClipboard = navigator.clipboard;

afterEach(() => {
  Object.defineProperty(navigator, "clipboard", {
    value: originalClipboard,
    configurable: true,
  });
});

function stubClipboard(): ReturnType<typeof mock> {
  const writeText = mock(() => Promise.resolve());
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
  return writeText;
}

describe("CopyButton", () => {
  test("renders the label by default", () => {
    stubClipboard();
    render(<CopyButton text="hello" />);
    expect(screen.getByRole("button", { name: "Copy" })).toBeTruthy();
  });

  test("copies the exact text on click", async () => {
    const writeText = stubClipboard();
    render(<CopyButton text="exact-value" />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    });

    expect(writeText).toHaveBeenCalledWith("exact-value");
  });

  test("switches to the copied label after a successful copy", async () => {
    stubClipboard();
    render(<CopyButton text="hello" copiedLabel="Copied!" />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    });

    expect(screen.getByRole("button", { name: "Copied!" })).toBeTruthy();
  });

  test("iconOnly renders a labelled icon button with no visible text", () => {
    stubClipboard();
    render(<CopyButton text="hello" iconOnly label="Copy value" />);

    const button = screen.getByRole("button", { name: "Copy value" });
    expect(button.textContent).toBe("");
  });
});
