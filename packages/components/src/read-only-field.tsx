import type { ReactNode } from "react";

export interface ReadOnlyFieldProps {
  label: string;
  value: ReactNode;
  mono?: boolean;
}

/** Definition-list pair for a read-only detail view. See `InfoField` for the uppercase-label, div-based variant. */
export function ReadOnlyField({
  label,
  value,
  mono = false,
}: ReadOnlyFieldProps) {
  return (
    <div>
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className={mono ? "font-mono text-xs" : "text-sm"}>{value}</dd>
    </div>
  );
}
