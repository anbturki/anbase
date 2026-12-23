import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { Badge } from "../src/badge";

afterEach(cleanup);

describe("Badge", () => {
  test("solid/full is the default variant combination", () => {
    render(<Badge>New</Badge>);
    const badge = screen.getByText("New");
    expect(badge.className).toInclude("bg-primary");
    expect(badge.className).toInclude("text-primary-foreground");
    expect(badge.className).toInclude("rounded-full");
  });

  test("outline/lg renders the exact expected classes", () => {
    render(
      <Badge variant="outline" rounded="lg">
        Beta
      </Badge>,
    );
    const badge = screen.getByText("Beta");
    expect(badge.className).toInclude("border-border");
    expect(badge.className).toInclude("text-foreground");
    expect(badge.className).toInclude("rounded-lg");
    expect(badge.className).not.toInclude("bg-primary");
  });

  test("destructive/none renders the exact expected classes", () => {
    render(
      <Badge variant="destructive" rounded="none">
        Error
      </Badge>,
    );
    const badge = screen.getByText("Error");
    expect(badge.className).toInclude("bg-destructive");
    expect(badge.className).toInclude("rounded-none");
  });

  test("default size keeps the token padding and control font", () => {
    render(<Badge>New</Badge>);
    const badge = screen.getByText("New").className;
    expect(badge).toInclude("px-(--badge-padding-x)");
    expect(badge).toInclude("py-(--badge-padding-y)");
    expect(badge).toInclude("text-[length:var(--control-font-sm)]");
  });

  test("size=compact renders the compact treatment", () => {
    render(<Badge size="compact">New</Badge>);
    const badge = screen.getByText("New").className;
    expect(badge).toInclude("gap-1");
    expect(badge).toInclude("px-1.5");
    expect(badge).toInclude("py-0");
    expect(badge).toInclude("text-xs");
    expect(badge).not.toInclude("px-(--badge-padding-x)");
  });

  test("tone on the default solid variant fills with the tone color", () => {
    render(<Badge tone="success">Live</Badge>);
    const badge = screen.getByText("Live").className;
    expect(badge).toInclude("bg-success");
    expect(badge).toInclude("text-success-foreground");
    expect(badge).not.toInclude("bg-primary");
  });

  test("tone on outline colors the border and text only", () => {
    render(
      <Badge variant="outline" tone="warning">
        Degraded
      </Badge>,
    );
    const badge = screen.getByText("Degraded").className;
    expect(badge).toInclude("border-warning/50");
    expect(badge).toInclude("text-warning");
    expect(badge).not.toInclude("border-border");
    expect(badge).not.toInclude("text-foreground");
  });

  test("tone on secondary renders a soft tint", () => {
    render(
      <Badge variant="secondary" tone="info">
        Queued
      </Badge>,
    );
    const badge = screen.getByText("Queued").className;
    expect(badge).toInclude("bg-info/10");
    expect(badge).toInclude("text-info");
    expect(badge).not.toInclude("bg-secondary");
  });

  test("neutral tone uses muted tokens", () => {
    render(
      <Badge variant="secondary" tone="neutral">
        Idle
      </Badge>,
    );
    const badge = screen.getByText("Idle").className;
    expect(badge).toInclude("bg-muted");
    expect(badge).toInclude("text-muted-foreground");
  });

  test("tone does not recolor the destructive variant", () => {
    render(
      <Badge variant="destructive" tone="success">
        Error
      </Badge>,
    );
    const badge = screen.getByText("Error").className;
    expect(badge).toInclude("bg-destructive");
    expect(badge).not.toInclude("bg-success");
  });
});
