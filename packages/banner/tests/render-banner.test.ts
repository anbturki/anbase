import { describe, expect, test } from "bun:test";
import { printBanner, renderBanner } from "../src/render-banner";

describe("renderBanner", () => {
  test("lists every entry with its label", () => {
    const banner = renderBanner("shop (api)", [
      { label: "web", value: "http://localhost:3702" },
      { label: "api", value: "http://localhost:3700" },
    ]);

    expect(banner).toInclude("shop (api)");
    expect(banner).toInclude("web");
    expect(banner).toInclude("http://localhost:3702");
    expect(banner).toInclude("http://localhost:3700");
  });

  test("aligns values into a column", () => {
    const banner = renderBanner("t", [
      { label: "a", value: "x" },
      { label: "longer", value: "y" },
    ]);
    const columns = banner
      .split("\n")
      .filter((line) => line.endsWith("x") || line.endsWith("y"))
      .map((line) => line.length);

    expect(columns[0]).toBe(columns[1] as number);
  });

  test("a label longer than any fixed width still aligns, not truncates", () => {
    const banner = renderBanner("t", [
      { label: "a-very-long-service-name", value: "x" },
      { label: "db", value: "y" },
    ]);

    expect(banner).toInclude("a-very-long-service-name");
    const columns = banner
      .split("\n")
      .filter((line) => line.endsWith("x") || line.endsWith("y"))
      .map((line) => line.length);
    expect(columns[0]).toBe(columns[1] as number);
  });

  test("renders no entries as an otherwise-valid empty block", () => {
    const banner = renderBanner("t", []);
    expect(banner).toInclude("t");
  });

  test("an undefined value yields no row at all, never a labelled blank", () => {
    const banner = renderBanner("t", [
      { label: "web", value: "http://localhost:3702" },
      { label: "worker", value: undefined },
    ]);

    expect(banner).toInclude("web");
    expect(banner).not.toInclude("worker");
  });

  test("redacts a password on any value that is a url, without a per-call-site opt-in", () => {
    const banner = renderBanner("t", [
      { label: "db", value: "postgres://user:hunter2@host:5432/app" },
    ]);

    expect(banner).toInclude("postgres://user@host:5432/app");
    expect(banner).not.toInclude("hunter2");
  });

  test("leaves a non-url value alone rather than failing it closed", () => {
    const banner = renderBanner("t", [{ label: "port", value: "3700" }]);
    expect(banner).toInclude("port");
    expect(banner).toInclude("3700");
  });
});

describe("printBanner", () => {
  test("writes the rendered block through the injected writer", () => {
    let written: string | undefined;
    printBanner(
      "shop (api)",
      [{ label: "api", value: "http://localhost:3700" }],
      (output) => {
        written = output;
      },
    );

    expect(written).toInclude("shop (api)");
    expect(written).toInclude("http://localhost:3700");
  });

  test("defaults to console.log when no writer is given", () => {
    const originalLog = console.log;
    let logged: unknown;
    console.log = (output: unknown) => {
      logged = output;
    };
    try {
      printBanner("t", [{ label: "a", value: "b" }]);
    } finally {
      console.log = originalLog;
    }
    expect(String(logged)).toInclude("a");
  });
});
