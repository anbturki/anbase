import { Children, isValidElement, type ReactNode } from "react";

export function hasChildOfType(children: ReactNode, type: unknown): boolean {
  return Children.toArray(children).some(
    (child) => isValidElement(child) && child.type === type,
  );
}
