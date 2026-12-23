import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuTrigger,
} from "../src/context-menu";

afterEach(cleanup);

describe("ContextMenu", () => {
  test("renders a trigger, menu content stays unmounted until opened", () => {
    render(
      <ContextMenu>
        <ContextMenuTrigger>Right-click me</ContextMenuTrigger>
        <ContextMenuContent>
          <ContextMenuItem>Copy</ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>,
    );
    expect(screen.getByText("Right-click me")).toBeTruthy();
    expect(screen.queryByText("Copy")).toBeNull();
  });
});

describe("ContextMenuGroup", () => {
  test("wraps its items in a role=group element", () => {
    render(
      <ContextMenu>
        <ContextMenuTrigger>Right-click me</ContextMenuTrigger>
        <ContextMenuContent>
          <ContextMenuGroup>
            <ContextMenuItem>Copy</ContextMenuItem>
          </ContextMenuGroup>
        </ContextMenuContent>
      </ContextMenu>,
    );
    fireEvent.contextMenu(screen.getByText("Right-click me"));
    const group = screen.getByRole("group");
    expect(group.contains(screen.getByRole("menuitem", { name: "Copy" }))).toBe(
      true,
    );
  });
});
