import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "../src/table";

afterEach(cleanup);

describe("Table primitives", () => {
  test("renders a full table with every compound part", () => {
    render(
      <Table>
        <TableCaption>People</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell>Ada</TableCell>
          </TableRow>
        </TableBody>
        <TableFooter>
          <TableRow>
            <TableCell>1 person</TableCell>
          </TableRow>
        </TableFooter>
      </Table>,
    );

    expect(screen.getByText("People")).toBeTruthy();
    expect(screen.getByText("Name")).toBeTruthy();
    expect(screen.getByText("Ada")).toBeTruthy();
    expect(screen.getByText("1 person")).toBeTruthy();
  });

  test("TableRow uses the border/hover tokens shared with @anbase/components", () => {
    render(
      <table>
        <tbody>
          <TableRow data-testid="row">
            <TableCell>content</TableCell>
          </TableRow>
        </tbody>
      </table>,
    );
    const row = screen.getByTestId("row");
    expect(row.className).toInclude("border-border");
    expect(row.className).toInclude("hover:bg-muted/50");
  });

  test("className merges onto the default classes rather than replacing them", () => {
    render(
      <table>
        <tbody>
          <tr>
            <TableCell data-testid="cell" className="text-right">
              content
            </TableCell>
          </tr>
        </tbody>
      </table>,
    );
    const cell = screen.getByTestId("cell");
    expect(cell.className).toInclude("align-middle");
    expect(cell.className).toInclude("text-right");
  });

  test("containerClassName merges onto the scroll wrapper without moving to the table", () => {
    const { container } = render(
      <Table containerClassName="max-h-96" className="table-fixed">
        <TableBody />
      </Table>,
    );
    const table = container.querySelector("table");
    expect(table?.className).toInclude("table-fixed");
    expect(table?.parentElement?.className).toBe(
      "relative w-full overflow-auto max-h-96",
    );
  });
});
