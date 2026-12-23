import { afterEach, describe, expect, mock, test } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { KeyValueEditor } from "../src/key-value-editor";

afterEach(cleanup);

describe("KeyValueEditor", () => {
  test("shows an empty-state message with no entries", () => {
    render(<KeyValueEditor entries={[]} onChange={() => {}} />);
    expect(screen.getByText("No entries yet.")).toBeTruthy();
  });

  test("treats an undefined entries prop as empty instead of throwing", () => {
    render(<KeyValueEditor entries={undefined} onChange={() => {}} />);
    expect(screen.getByText("No entries yet.")).toBeTruthy();
  });

  test("renders one row per entry with key/value inputs", () => {
    render(
      <KeyValueEditor
        entries={[{ key: "Content-Type", value: "application/json" }]}
        onChange={() => {}}
      />,
    );
    expect(screen.getByDisplayValue("Content-Type")).toBeTruthy();
    expect(screen.getByDisplayValue("application/json")).toBeTruthy();
  });

  test("add appends a blank entry", () => {
    const onChange = mock(() => {});
    render(<KeyValueEditor entries={[]} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Add entry" }));
    expect(onChange).toHaveBeenCalledWith([{ key: "", value: "" }]);
  });

  test("remove drops the entry at that index", () => {
    const onChange = mock(() => {});
    render(
      <KeyValueEditor
        entries={[
          { key: "a", value: "1" },
          { key: "b", value: "2" },
        ]}
        onChange={onChange}
      />,
    );
    const removeButtons = screen.getAllByRole("button", {
      name: "Remove entry",
    });
    const firstRemove = removeButtons[0];
    if (!firstRemove)
      throw new Error("expected at least one Remove entry button");
    fireEvent.click(firstRemove);
    expect(onChange).toHaveBeenCalledWith([{ key: "b", value: "2" }]);
  });

  test("editing a key calls onChange with the patched entry", () => {
    const onChange = mock(() => {});
    render(
      <KeyValueEditor entries={[{ key: "", value: "" }]} onChange={onChange} />,
    );
    fireEvent.change(screen.getByPlaceholderText("Key"), {
      target: { value: "X-Trace-Id" },
    });
    expect(onChange).toHaveBeenCalledWith([{ key: "X-Trace-Id", value: "" }]);
  });

  test("add is disabled once maxEntries is reached", () => {
    render(
      <KeyValueEditor
        entries={[{ key: "a", value: "1" }]}
        onChange={() => {}}
        maxEntries={1}
      />,
    );
    expect(
      screen
        .getByRole("button", { name: "Add entry" })
        .hasAttribute("disabled"),
    ).toBe(true);
  });

  test("value inputs are plain text by default", () => {
    render(
      <KeyValueEditor
        entries={[{ key: "a", value: "1" }]}
        onChange={() => {}}
      />,
    );
    const value = screen.getByDisplayValue("1");
    expect(value.getAttribute("type")).not.toBe("password");
    expect(value.hasAttribute("autocomplete")).toBe(false);
  });

  test("secret masks value inputs and opts out of autofill", () => {
    render(
      <KeyValueEditor
        entries={[{ key: "API_KEY", value: "s3cret" }]}
        onChange={() => {}}
        secret
      />,
    );
    const value = screen.getByDisplayValue("s3cret");
    expect(value.getAttribute("type")).toBe("password");
    expect(value.getAttribute("autocomplete")).toBe("new-password");
    const key = screen.getByDisplayValue("API_KEY");
    expect(key.getAttribute("type")).not.toBe("password");
    expect(key.getAttribute("autocomplete")).toBe("off");
  });

  test("rows get default accessible names that include the row number", () => {
    render(
      <KeyValueEditor
        entries={[
          { key: "a", value: "1" },
          { key: "b", value: "2" },
        ]}
        onChange={() => {}}
      />,
    );
    expect(screen.getByRole("textbox", { name: "Entry 1 key" })).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Entry 2 value" })).toBeTruthy();
  });

  test("rowAriaLabel names each row's key, value and remove button", () => {
    const onChange = mock(() => {});
    render(
      <KeyValueEditor
        entries={[
          { key: "Authorization", value: "x" },
          { key: "", value: "y" },
        ]}
        onChange={onChange}
        rowAriaLabel={(row, index) => row.key || `header ${index + 1}`}
      />,
    );
    expect(
      screen.getByRole("textbox", { name: "Authorization key" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("textbox", { name: "Authorization value" }),
    ).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "header 2 key" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove header 2" }));
    expect(onChange).toHaveBeenCalledWith([
      { key: "Authorization", value: "x" },
    ]);
    expect(
      screen.getByRole("button", { name: "Remove Authorization" }),
    ).toBeTruthy();
  });
});
