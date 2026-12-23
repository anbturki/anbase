import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { Inbox } from "lucide-react";
import { PageHeader } from "../src/page-header";

afterEach(cleanup);

describe("PageHeader", () => {
  test("renders title and description", () => {
    render(<PageHeader title="Members" description="Everyone on this team." />);
    expect(screen.getByRole("heading", { name: "Members" })).toBeTruthy();
    expect(screen.getByText("Everyone on this team.")).toBeTruthy();
  });

  test("renders an icon and actions when given", () => {
    render(
      <PageHeader
        title="Members"
        icon={Inbox}
        actions={<button type="button">Invite</button>}
      />,
    );
    expect(screen.getByRole("button", { name: "Invite" })).toBeTruthy();
  });

  test("omits the title block entirely when neither title nor description is given", () => {
    render(<PageHeader actions={<button type="button">Invite</button>} />);
    expect(screen.queryByRole("heading")).toBeNull();
  });
});
