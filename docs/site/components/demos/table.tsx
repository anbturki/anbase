"use client";
import { Avatar, AvatarFallback, Badge } from "@anbase/components";
import { type ColumnDef, DataTable } from "@anbase/table";
import { useState } from "react";

type Member = { id: string; name: string; role: string; active: boolean };
const MEMBERS: Member[] = [
  { id: "1", name: "Mona Adel", role: "Owner", active: true },
  { id: "2", name: "Tariq Aziz", role: "Editor", active: true },
  { id: "3", name: "Lina Park", role: "Editor", active: false },
  { id: "4", name: "Sam Okoro", role: "Viewer", active: true },
];
const columns: ColumnDef<Member>[] = [
  {
    accessorKey: "name",
    header: "Name",
    cell: ({ row }) => (
      <span className="flex items-center gap-2 font-medium">
        <Avatar className="size-5">
          <AvatarFallback className="text-[9px]">
            {row.original.name
              .split(" ")
              .map((w) => w[0])
              .join("")}
          </AvatarFallback>
        </Avatar>
        {row.original.name}
      </span>
    ),
  },
  { accessorKey: "role", header: "Role" },
  {
    id: "s",
    header: "Status",
    cell: ({ row }) => (
      <Badge
        size="compact"
        variant="secondary"
        tone={row.original.active ? "success" : "neutral"}
      >
        {row.original.active ? "Active" : "Away"}
      </Badge>
    ),
  },
];
export function TableDemo() {
  const [sel, setSel] = useState<Readonly<Record<string, boolean>>>({
    "2": true,
  });
  return (
    <div className="w-full min-w-0">
      <DataTable
        columns={columns}
        data={MEMBERS}
        density="compact"
        getRowId={(r) => r.id}
        enableRowSelection
        rowSelection={sel}
        onRowSelectionChange={setSel}
      />
    </div>
  );
}
