import { cn, layout } from "@anbase/ui";
import type { HTMLAttributes, ReactNode } from "react";
import { SidebarInset } from "./sidebar";

export interface ShellMainProps extends HTMLAttributes<HTMLElement> {
  /** Merged onto the centred content column inside the panel. */
  contentClassName?: string;
  children: ReactNode;
}

const SHELL_MAIN_CLASS = cn(layout("scrollRegion"), "min-w-0");

function ShellMainBody({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "mx-auto flex min-h-full w-full max-w-6xl flex-col gap-4 p-4 md:p-6",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function ShellMain({
  className,
  contentClassName,
  children,
  ...props
}: ShellMainProps) {
  return (
    <main
      className={cn(SHELL_MAIN_CLASS, "bg-background", className)}
      {...props}
    >
      <ShellMainBody className={contentClassName}>{children}</ShellMainBody>
    </main>
  );
}

/**
 * The raised panel is `SidebarInset`'s, read off the `--sidebar-inset-*`
 * tokens, and kept on mobile as the shell always did. `static block` undoes
 * its `relative flex`, so the panel lays out its content exactly as
 * `ShellMain` does.
 */
const SHELL_INSET_LAYOUT_CLASS = "static block";

export function ShellInsetMain({
  className,
  contentClassName,
  children,
  ...props
}: ShellMainProps) {
  return (
    <SidebarInset
      className={cn(SHELL_INSET_LAYOUT_CLASS, SHELL_MAIN_CLASS, className)}
      raiseOnMobile
      {...props}
    >
      <ShellMainBody className={contentClassName}>{children}</ShellMainBody>
    </SidebarInset>
  );
}
