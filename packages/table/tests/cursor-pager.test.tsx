import { afterEach, describe, expect, mock, test } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { CursorPager } from "../src/cursor-pager";

afterEach(cleanup);

describe("CursorPager", () => {
  test("renders nothing when the range is empty", () => {
    const { container } = render(
      <CursorPager
        rangeStart={0}
        rangeEnd={0}
        hasPreviousPage={false}
        hasNextPage={false}
        onPrevious={() => {}}
        onNext={() => {}}
      />,
    );
    expect(container.firstChild).toBeNull();
  });

  test("shows the range and total, disables nav buttons per the page's edge", () => {
    render(
      <CursorPager
        rangeStart={1}
        rangeEnd={30}
        total={248}
        hasPreviousPage={false}
        hasNextPage={true}
        onPrevious={() => {}}
        onNext={() => {}}
      />,
    );
    expect(screen.getByText("1-30 of 248")).toBeTruthy();
    expect(
      (
        screen.getByRole("button", {
          name: "Previous page",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(
      (screen.getByRole("button", { name: "Next page" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
  });

  test("onNext/onPrevious fire on click", () => {
    const onNext = mock(() => {});
    const onPrevious = mock(() => {});
    render(
      <CursorPager
        rangeStart={31}
        rangeEnd={60}
        hasPreviousPage={true}
        hasNextPage={true}
        onPrevious={onPrevious}
        onNext={onNext}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    fireEvent.click(screen.getByRole("button", { name: "Previous page" }));
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(onPrevious).toHaveBeenCalledTimes(1);
  });

  test("omits the page-size selector unless size, options, and the change handler are all given", () => {
    render(
      <CursorPager
        rangeStart={1}
        rangeEnd={10}
        hasPreviousPage={false}
        hasNextPage={false}
        onPrevious={() => {}}
        onNext={() => {}}
        pageSize={10}
      />,
    );
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  test("renders the page-size selector when fully configured", () => {
    render(
      <CursorPager
        rangeStart={1}
        rangeEnd={10}
        hasPreviousPage={false}
        hasNextPage={false}
        onPrevious={() => {}}
        onNext={() => {}}
        pageSize={10}
        pageSizeOptions={[10, 20, 50]}
        onPageSizeChange={() => {}}
      />,
    );
    expect(
      screen.getByRole("combobox", { name: "Rows per page" }),
    ).toBeTruthy();
  });

  test("prevLabel/nextLabel rename the nav buttons, defaults stay Previous/Next page", () => {
    const { rerender } = render(
      <CursorPager
        rangeStart={1}
        rangeEnd={10}
        hasPreviousPage
        hasNextPage
        onPrevious={() => {}}
        onNext={() => {}}
      />,
    );
    expect(screen.getByRole("button", { name: "Previous page" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Next page" })).toBeTruthy();

    rerender(
      <CursorPager
        rangeStart={1}
        rangeEnd={10}
        hasPreviousPage
        hasNextPage
        onPrevious={() => {}}
        onNext={() => {}}
        prevLabel="Newer"
        nextLabel="Older"
      />,
    );
    expect(screen.getByRole("button", { name: "Newer" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Older" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Previous page" })).toBeNull();
  });
});
