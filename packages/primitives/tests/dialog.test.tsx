import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
  DialogTrigger,
} from "../src/index";

afterEach(cleanup);

describe("Dialog primitives", () => {
  test("renders the trigger and, once open, the portalled content", () => {
    const { getByText } = render(
      <DialogRoot defaultOpen>
        <DialogTrigger>Open</DialogTrigger>
        <DialogPortal>
          <DialogOverlay />
          <DialogContent>
            <DialogTitle>Title</DialogTitle>
            <DialogDescription>Description</DialogDescription>
            <DialogClose>Close</DialogClose>
          </DialogContent>
        </DialogPortal>
      </DialogRoot>,
    );

    expect(getByText("Open")).toBeTruthy();
    expect(getByText("Title")).toBeTruthy();
    expect(getByText("Description")).toBeTruthy();
  });

  test("does not render the content when closed", () => {
    const { queryByText } = render(
      <DialogRoot>
        <DialogTrigger>Open</DialogTrigger>
        <DialogPortal>
          <DialogContent>
            <DialogTitle>Title</DialogTitle>
            <DialogDescription>Description</DialogDescription>
          </DialogContent>
        </DialogPortal>
      </DialogRoot>,
    );

    expect(queryByText("Title")).toBe(null);
  });
});
