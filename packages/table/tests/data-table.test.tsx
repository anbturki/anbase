import { afterEach, describe, expect, mock, test } from "bun:test";
import { DENSITY_ATTRIBUTE } from "@anbase/ui";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { type ColumnDef, DataTable } from "../src/data-table";

afterEach(cleanup);

type Person = {
  id: string;
  name: string;
  email: string;
};

const PEOPLE: Person[] = [
  { id: "1", name: "Ada Lovelace", email: "ada@example.com" },
  { id: "2", name: "Grace Hopper", email: "grace@example.com" },
];

const COLUMNS: ColumnDef<Person>[] = [
  { id: "name", header: "Name", accessorKey: "name" },
  { id: "email", header: "Email", accessorKey: "email" },
];

describe("DataTable", () => {
  test("loading state renders skeleton placeholder rows instead of data", () => {
    const { container } = render(
      <DataTable columns={COLUMNS} data={[]} isLoading />,
    );
    const skeletons = container.querySelectorAll(".animate-pulse");
    expect(skeletons.length).toBeGreaterThan(0);
    expect(screen.queryByText("Ada Lovelace")).toBeNull();
  });

  test("empty state renders a centered message when there is no data", () => {
    render(
      <DataTable columns={COLUMNS} data={[]} emptyMessage="Nothing here" />,
    );
    const message = screen.getByText("Nothing here");
    expect(message.parentElement?.className).toInclude("items-center");
    expect(message.parentElement?.className).toInclude("justify-center");
  });

  test("error state renders its title with the destructive token and the message beside it", () => {
    render(
      <DataTable
        columns={COLUMNS}
        data={[]}
        error={new Error("boom")}
        errorTitle="Could not load people"
      />,
    );
    const title = screen.getByText("Could not load people");
    expect(title.className).toInclude("text-destructive");
    expect(screen.queryByText("Name")).toBeNull();
  });

  test("error state falls back to the error's own message when none is given", () => {
    render(<DataTable columns={COLUMNS} data={[]} error={new Error("boom")} />);
    expect(screen.getByText("boom")).toBeTruthy();
  });

  test("renders real data across at least two columns", () => {
    render(<DataTable columns={COLUMNS} data={PEOPLE} />);
    expect(screen.getByText("Ada Lovelace")).toBeTruthy();
    expect(screen.getByText("ada@example.com")).toBeTruthy();
    expect(screen.getByText("Grace Hopper")).toBeTruthy();
    expect(screen.getByText("grace@example.com")).toBeTruthy();
  });

  test("manual pagination controls call onPaginationChange with the next page", () => {
    const onPaginationChange = mock((updaterOrValue: unknown) => {
      const next =
        typeof updaterOrValue === "function"
          ? (
              updaterOrValue as (old: {
                pageIndex: number;
                pageSize: number;
              }) => unknown
            )({
              pageIndex: 0,
              pageSize: 10,
            })
          : updaterOrValue;
      expect(next).toEqual({ pageIndex: 1, pageSize: 10 });
    });

    render(
      <DataTable
        columns={COLUMNS}
        data={PEOPLE}
        manualPagination
        pageIndex={0}
        pageSize={10}
        pageCount={3}
        onPaginationChange={onPaginationChange}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(onPaginationChange).toHaveBeenCalledTimes(1);

    const previousButton = screen.getByRole("button", {
      name: "Previous",
    }) as HTMLButtonElement;
    expect(previousButton.disabled).toBe(true);
  });

  test("row actions render a button per action and invoke onClick with the row", () => {
    const onClick = mock((_row: Person) => {});
    render(
      <DataTable
        columns={COLUMNS}
        data={PEOPLE}
        actions={[{ label: "Edit", onClick }]}
      />,
    );

    const editButtons = screen.getAllByRole("button", { name: "Edit" });
    expect(editButtons).toHaveLength(PEOPLE.length);

    fireEvent.click(editButtons[0] as HTMLElement);
    expect(onClick).toHaveBeenCalledWith(PEOPLE[0]);
  });

  test("filters slot renders above the table", () => {
    render(
      <DataTable
        columns={COLUMNS}
        data={PEOPLE}
        filters={<input placeholder="Search people" />}
      />,
    );
    expect(screen.getByPlaceholderText("Search people")).toBeTruthy();
  });

  test("row selection: checking a row calls onRowSelectionChange with its id added", () => {
    const onRowSelectionChange = mock((_next: Record<string, boolean>) => {});
    render(
      <DataTable
        columns={COLUMNS}
        data={PEOPLE}
        enableRowSelection
        rowSelection={{}}
        onRowSelectionChange={onRowSelectionChange}
        getRowId={(row) => row.id}
      />,
    );

    const rowCheckboxes = screen.getAllByRole("checkbox", {
      name: "Select row",
    });
    fireEvent.click(rowCheckboxes[0] as HTMLElement);

    expect(onRowSelectionChange).toHaveBeenCalledWith({ "1": true });
  });

  test("row selection: the header checkbox selects every visible row", () => {
    const onRowSelectionChange = mock((_next: Record<string, boolean>) => {});
    render(
      <DataTable
        columns={COLUMNS}
        data={PEOPLE}
        enableRowSelection
        rowSelection={{}}
        onRowSelectionChange={onRowSelectionChange}
        getRowId={(row) => row.id}
      />,
    );

    fireEvent.click(
      screen.getByRole("checkbox", { name: "Select all rows on this page" }),
    );

    expect(onRowSelectionChange).toHaveBeenCalledWith({
      "1": true,
      "2": true,
    });
  });

  test("bulk actions bar appears once a row is selected and invokes its action", () => {
    const onBulkDelete = mock(() => {});
    render(
      <DataTable
        columns={COLUMNS}
        data={PEOPLE}
        enableRowSelection
        rowSelection={{ "1": true }}
        getRowId={(row) => row.id}
        bulkActions={[{ label: "Delete", onClick: onBulkDelete }]}
      />,
    );

    expect(screen.getByText("1 selected")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(onBulkDelete).toHaveBeenCalledTimes(1);
  });

  test("no bulk actions bar when nothing is selected", () => {
    render(
      <DataTable
        columns={COLUMNS}
        data={PEOPLE}
        enableRowSelection
        rowSelection={{}}
        getRowId={(row) => row.id}
        bulkActions={[{ label: "Delete", onClick: () => {} }]}
      />,
    );
    expect(screen.queryByText(/selected/)).toBeNull();
  });

  test("renderExpanded: clicking a row reveals its expanded content", () => {
    render(
      <DataTable
        columns={COLUMNS}
        data={PEOPLE}
        getRowId={(row) => row.id}
        renderExpanded={(row) => <div>Details for {row.name}</div>}
      />,
    );

    expect(screen.queryByText("Details for Ada Lovelace")).toBeNull();
    fireEvent.click(screen.getByText("Ada Lovelace"));
    expect(screen.getByText("Details for Ada Lovelace")).toBeTruthy();
  });

  test("renderExpanded: clicking again collapses it, other rows stay unaffected", () => {
    render(
      <DataTable
        columns={COLUMNS}
        data={PEOPLE}
        getRowId={(row) => row.id}
        renderExpanded={(row) => <div>Details for {row.name}</div>}
      />,
    );

    fireEvent.click(screen.getByText("Ada Lovelace"));
    fireEvent.click(screen.getByText("Grace Hopper"));
    expect(screen.getByText("Details for Ada Lovelace")).toBeTruthy();
    expect(screen.getByText("Details for Grace Hopper")).toBeTruthy();

    fireEvent.click(screen.getByText("Ada Lovelace"));
    expect(screen.queryByText("Details for Ada Lovelace")).toBeNull();
    expect(screen.getByText("Details for Grace Hopper")).toBeTruthy();
  });

  test("renderExpanded: pressing Enter toggles the row from the keyboard", () => {
    render(
      <DataTable
        columns={COLUMNS}
        data={PEOPLE}
        getRowId={(row) => row.id}
        renderExpanded={(row) => <div>Details for {row.name}</div>}
      />,
    );

    const row = screen.getByText("Ada Lovelace").closest("tr") as HTMLElement;
    fireEvent.keyDown(row, { key: "Enter" });
    expect(screen.getByText("Details for Ada Lovelace")).toBeTruthy();
  });

  test("onRowClick: clicking a row invokes it with the row's data", () => {
    const onRowClick = mock((_row: Person) => {});
    render(
      <DataTable
        columns={COLUMNS}
        data={PEOPLE}
        getRowId={(row) => row.id}
        onRowClick={onRowClick}
      />,
    );

    fireEvent.click(screen.getByText("Grace Hopper"));
    expect(onRowClick).toHaveBeenCalledWith(PEOPLE[1]);
  });

  test("selectedKey highlights the matching row via data-state", () => {
    render(
      <DataTable
        columns={COLUMNS}
        data={PEOPLE}
        getRowId={(row) => row.id}
        onRowClick={() => {}}
        selectedKey="2"
      />,
    );

    const selectedRow = screen.getByText("Grace Hopper").closest("tr");
    const unselectedRow = screen.getByText("Ada Lovelace").closest("tr");
    expect(selectedRow?.getAttribute("data-state")).toBe("selected");
    expect(unselectedRow?.getAttribute("data-state")).toBeNull();
  });

  test("renderExpanded takes precedence over onRowClick when both are given", () => {
    const onRowClick = mock((_row: Person) => {});
    render(
      <DataTable
        columns={COLUMNS}
        data={PEOPLE}
        getRowId={(row) => row.id}
        onRowClick={onRowClick}
        renderExpanded={(row) => <div>Details for {row.name}</div>}
      />,
    );

    fireEvent.click(screen.getByText("Ada Lovelace"));
    expect(onRowClick).not.toHaveBeenCalled();
    expect(screen.getByText("Details for Ada Lovelace")).toBeTruthy();
  });

  test("clicking a row action does not also toggle the row's expansion", () => {
    const onEdit = mock((_row: Person) => {});
    render(
      <DataTable
        columns={COLUMNS}
        data={PEOPLE}
        getRowId={(row) => row.id}
        actions={[{ label: "Edit", onClick: onEdit }]}
        renderExpanded={(row) => <div>Details for {row.name}</div>}
      />,
    );

    fireEvent.click(
      screen.getAllByRole("button", { name: "Edit" })[0] as HTMLElement,
    );
    expect(onEdit).toHaveBeenCalledWith(PEOPLE[0]);
    expect(screen.queryByText("Details for Ada Lovelace")).toBeNull();
  });
});

describe("DataTable root layout", () => {
  // `layout("column")` deliberately stopped asserting a height, so this root
  // composes `fill` explicitly. Without that it would silently become
  // auto-height for every consumer, whose parents this package cannot see.
  test("is a full-height flex column", () => {
    const { container } = render(<DataTable columns={COLUMNS} data={PEOPLE} />);
    const root = container.firstElementChild;

    expect([...(root?.classList ?? [])].sort()).toEqual([
      "flex",
      "flex-col",
      "h-full",
      "min-h-0",
    ]);
  });
});

describe("DataTable selectedKey without onRowClick", () => {
  test("highlights the matching row as a pure accent, rows stay non-interactive", () => {
    render(
      <DataTable
        columns={COLUMNS}
        data={PEOPLE}
        getRowId={(row) => row.id}
        selectedKey="1"
      />,
    );
    const selectedRow = screen.getByText("Ada Lovelace").closest("tr");
    const otherRow = screen.getByText("Grace Hopper").closest("tr");
    expect(selectedRow?.getAttribute("data-state")).toBe("selected");
    expect(otherRow?.getAttribute("data-state")).toBeNull();
    expect(selectedRow?.getAttribute("tabindex")).toBeNull();
  });

  test("stays independent of checkbox selection", () => {
    render(
      <DataTable
        columns={COLUMNS}
        data={PEOPLE}
        getRowId={(row) => row.id}
        enableRowSelection
        rowSelection={{}}
        onRowSelectionChange={() => {}}
        selectedKey="2"
      />,
    );
    const checkboxes = screen.getAllByRole("checkbox", { name: "Select row" });
    expect(
      checkboxes.every((box) => box.getAttribute("aria-checked") === "false"),
    ).toBe(true);
    expect(
      screen
        .getByText("Grace Hopper")
        .closest("tr")
        ?.getAttribute("data-state"),
    ).toBe("selected");
  });

  test("is ignored while renderExpanded is set", () => {
    render(
      <DataTable
        columns={COLUMNS}
        data={PEOPLE}
        getRowId={(row) => row.id}
        selectedKey="1"
        renderExpanded={(row) => <div>Details for {row.name}</div>}
      />,
    );
    expect(
      screen
        .getByText("Ada Lovelace")
        .closest("tr")
        ?.getAttribute("data-state"),
    ).toBeNull();
  });
});

describe("DataTable density", () => {
  test("default leaves the density attribute off so the table inherits it", () => {
    const { container } = render(<DataTable columns={COLUMNS} data={PEOPLE} />);
    expect(
      container.querySelector("table")?.hasAttribute(DENSITY_ATTRIBUTE),
    ).toBe(false);
  });

  test("compact scopes the compact density tokens to the table", () => {
    const { container } = render(
      <DataTable columns={COLUMNS} data={PEOPLE} density="compact" />,
    );
    expect(
      container.querySelector("table")?.getAttribute(DENSITY_ATTRIBUTE),
    ).toBe("compact");
  });
});

describe("DataTable scroll container and sticky header", () => {
  test("defaults keep today's container and header classes", () => {
    const { container } = render(<DataTable columns={COLUMNS} data={PEOPLE} />);
    const scroll = container.querySelector("table")?.parentElement;
    expect(scroll?.className).toBe("relative w-full overflow-auto");
    expect(container.querySelector("thead")?.className).not.toInclude("sticky");
  });

  test("defaults keep the collapsed header border and add no separator shadow", () => {
    const { container } = render(<DataTable columns={COLUMNS} data={PEOPLE} />);
    const headerClasses = container
      .querySelector("thead")
      ?.className.split(" ");
    expect(headerClasses).toContain("[&_tr]:border-b-(length:--border-width)");
    expect(headerClasses).not.toContain("[&_tr]:border-b-0");
    expect(headerClasses?.some((c) => c.includes("shadow"))).toBe(false);
  });

  test("stickyHeader draws the separator as an inset shadow on the header cells instead of the collapsed border", () => {
    const { container } = render(
      <DataTable columns={COLUMNS} data={PEOPLE} stickyHeader />,
    );
    const headerClasses = container
      .querySelector("thead")
      ?.className.split(" ");
    expect(headerClasses).toContain("[&_tr]:border-b-0");
    expect(headerClasses).not.toContain(
      "[&_tr]:border-b-(length:--border-width)",
    );
    expect(headerClasses).toContain(
      "[&_th]:shadow-[inset_0_calc(-1*var(--table-sticky-header-separator-width,var(--border-width)))_0_var(--table-sticky-header-separator-color,var(--color-border))]",
    );
  });

  test("stickyHeader pins the header and lets the container take the leftover height", () => {
    const { container } = render(
      <DataTable columns={COLUMNS} data={PEOPLE} stickyHeader />,
    );
    const headerClasses = container
      .querySelector("thead")
      ?.className.split(" ");
    expect(headerClasses).toContain("sticky");
    expect(headerClasses).toContain("top-0");
    expect(headerClasses).toContain(
      "bg-[var(--table-sticky-header-bg,var(--color-background))]",
    );
    const scrollClasses = container
      .querySelector("table")
      ?.parentElement?.className.split(" ");
    expect(scrollClasses).toContain("flex-1");
    expect(scrollClasses).toContain("min-h-0");
    expect(scrollClasses).toContain("overflow-auto");
  });

  test("containerClassName lands on the scroll container, not the table", () => {
    const { container } = render(
      <DataTable
        columns={COLUMNS}
        data={PEOPLE}
        containerClassName="max-h-96"
      />,
    );
    const table = container.querySelector("table");
    expect(table?.parentElement?.className).toInclude("max-h-96");
    expect(table?.className).not.toInclude("max-h-96");
  });
});
