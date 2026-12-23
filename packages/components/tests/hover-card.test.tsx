import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "../src/hover-card";

afterEach(cleanup);

describe("HoverCard", () => {
  test("renders a trigger, content stays unmounted until opened", () => {
    render(
      <HoverCard>
        <HoverCardTrigger>@anbase</HoverCardTrigger>
        <HoverCardContent>Profile preview</HoverCardContent>
      </HoverCard>,
    );
    expect(screen.getByText("@anbase")).toBeTruthy();
    expect(screen.queryByText("Profile preview")).toBeNull();
  });
});
