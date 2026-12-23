import { describe, expect, test } from "bun:test";
import { formatRelativeTime } from "../src/lib/relative-time";

describe("formatRelativeTime", () => {
  test("formats a past time in minutes", () => {
    const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);
    expect(formatRelativeTime(fiveMinutesAgo)).toBe("5 minutes ago");
  });

  test("formats a future time in hours", () => {
    const inTwoHours = new Date(Date.now() + 2 * 60 * 60 * 1000);
    expect(formatRelativeTime(inTwoHours)).toBe("in 2 hours");
  });

  test("falls back to seconds for a time under a minute away", () => {
    const tenSecondsAgo = new Date(Date.now() - 10 * 1000);
    expect(formatRelativeTime(tenSecondsAgo)).toBe("10 seconds ago");
  });

  test("formats a past time in days", () => {
    const threeDaysAgo = new Date(Date.now() - 3 * 86400 * 1000);
    expect(formatRelativeTime(threeDaysAgo)).toBe("3 days ago");
  });
});
