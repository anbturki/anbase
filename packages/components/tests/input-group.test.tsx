import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from "../src/input-group";

afterEach(cleanup);

describe("InputGroup", () => {
  test("marks its control with data-slot so wrapper focus/invalid states can key off it", () => {
    render(
      <InputGroup>
        <InputGroupInput placeholder="email" />
      </InputGroup>,
    );
    expect(screen.getByPlaceholderText("email").getAttribute("data-slot")).toBe(
      "input-group-control",
    );
  });

  test("clicking an addon focuses the sibling input", () => {
    render(
      <InputGroup>
        <InputGroupAddon>
          <InputGroupText>@</InputGroupText>
        </InputGroupAddon>
        <InputGroupInput placeholder="username" />
      </InputGroup>,
    );
    fireEvent.click(screen.getByText("@"));
    expect(document.activeElement).toBe(
      screen.getByPlaceholderText("username"),
    );
  });

  test("a click on a nested button does not steal focus from it", () => {
    render(
      <InputGroup>
        <InputGroupInput placeholder="query" />
        <InputGroupAddon align="inline-end">
          <button type="button">clear</button>
        </InputGroupAddon>
      </InputGroup>,
    );
    fireEvent.click(screen.getByRole("button", { name: "clear" }));
    expect(document.activeElement).not.toBe(
      screen.getByPlaceholderText("query"),
    );
  });
});
