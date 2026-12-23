import { REGISTRY_DEPENDENCY_SPECS, spec } from "../dependency-specs";
import type { RegistryItem } from "../types";

const CONTENT = `"use client";

import { Drawer as DrawerPrimitive } from "@base-ui/react/drawer";
import { cn } from "@anbase/ui";
import type { ComponentProps } from "react";

type StateClassName<State> =
  | string
  | ((state: State) => string | undefined)
  | undefined;

function mergeClassName<State>(
  base: string,
  className: StateClassName<State>,
): StateClassName<State> {
  if (typeof className === "function") {
    return (state) => cn(base, className(state));
  }
  return cn(base, className);
}

const TRANSITION_CLASSES =
  "duration-[var(--drawer-duration,450ms)] ease-[var(--drawer-easing,cubic-bezier(0.32,0.72,0,1))] data-swiping:duration-0 data-ending-style:duration-[calc(var(--drawer-swipe-strength,1)*var(--drawer-release-duration,400ms))] motion-reduce:transition-none";

const OVERLAY_CLASSES =
  "fixed inset-0 z-50 bg-overlay/80 opacity-[calc(1-var(--drawer-swipe-progress,0))] transition-opacity data-starting-style:opacity-0 data-ending-style:opacity-0";

const POPUP_CLASSES = [
  "group/drawer-content pointer-events-auto fixed z-50 flex h-auto flex-col bg-background text-foreground outline-hidden transition-transform transform-(--drawer-translate) data-starting-style:transform-(--drawer-closed-transform) data-ending-style:transform-(--drawer-closed-transform) data-swiping:select-none",
  "data-[swipe-direction=up]:inset-x-0 data-[swipe-direction=up]:top-0 data-[swipe-direction=up]:max-h-[var(--drawer-max-height,80%)] data-[swipe-direction=up]:rounded-b-lg data-[swipe-direction=up]:border-b-(length:--border-width) data-[swipe-direction=up]:[--drawer-translate:translate3d(0,calc(var(--drawer-snap-point-offset,0px)+var(--drawer-swipe-movement-y,0px)),0)] data-[swipe-direction=up]:[--drawer-closed-transform:translate3d(0,-100%,0)]",
  "data-[swipe-direction=down]:inset-x-0 data-[swipe-direction=down]:bottom-0 data-[swipe-direction=down]:max-h-[var(--drawer-max-height,80%)] data-[swipe-direction=down]:rounded-t-lg data-[swipe-direction=down]:border-t-(length:--border-width) data-[swipe-direction=down]:[--drawer-translate:translate3d(0,calc(var(--drawer-snap-point-offset,0px)+var(--drawer-swipe-movement-y,0px)),0)] data-[swipe-direction=down]:[--drawer-closed-transform:translate3d(0,100%,0)]",
  "data-[swipe-direction=right]:inset-y-0 data-[swipe-direction=right]:right-0 data-[swipe-direction=right]:w-[var(--drawer-width,75%)] data-[swipe-direction=right]:border-l-(length:--border-width) data-[swipe-direction=right]:sm:max-w-[var(--drawer-max-width,24rem)] data-[swipe-direction=right]:[--drawer-translate:translate3d(var(--drawer-swipe-movement-x,0px),0,0)] data-[swipe-direction=right]:[--drawer-closed-transform:translate3d(100%,0,0)]",
  "data-[swipe-direction=left]:inset-y-0 data-[swipe-direction=left]:left-0 data-[swipe-direction=left]:w-[var(--drawer-width,75%)] data-[swipe-direction=left]:border-r-(length:--border-width) data-[swipe-direction=left]:sm:max-w-[var(--drawer-max-width,24rem)] data-[swipe-direction=left]:[--drawer-translate:translate3d(var(--drawer-swipe-movement-x,0px),0,0)] data-[swipe-direction=left]:[--drawer-closed-transform:translate3d(-100%,0,0)]",
  TRANSITION_CLASSES,
].join(" ");

export function Drawer(props: ComponentProps<typeof DrawerPrimitive.Root>) {
  return <DrawerPrimitive.Root {...props} />;
}

export function DrawerTrigger(
  props: ComponentProps<typeof DrawerPrimitive.Trigger>,
) {
  return <DrawerPrimitive.Trigger data-slot="drawer-trigger" {...props} />;
}

export function DrawerPortal(
  props: ComponentProps<typeof DrawerPrimitive.Portal>,
) {
  return <DrawerPrimitive.Portal data-slot="drawer-portal" {...props} />;
}

export function DrawerClose(
  props: ComponentProps<typeof DrawerPrimitive.Close>,
) {
  return <DrawerPrimitive.Close data-slot="drawer-close" {...props} />;
}

export function DrawerOverlay({
  className,
  ...props
}: ComponentProps<typeof DrawerPrimitive.Backdrop>) {
  return (
    <DrawerPrimitive.Backdrop
      data-slot="drawer-overlay"
      className={mergeClassName(
        cn(OVERLAY_CLASSES, TRANSITION_CLASSES),
        className,
      )}
      {...props}
    />
  );
}

export function DrawerGrabber({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      aria-hidden="true"
      data-slot="drawer-grabber"
      className={cn(
        "mx-auto mt-4 hidden h-2 w-[var(--drawer-grabber-width,100px)] shrink-0 rounded-full bg-muted group-data-[swipe-direction=down]/drawer-content:block",
        className,
      )}
      {...props}
    />
  );
}

export interface DrawerContentProps
  extends ComponentProps<typeof DrawerPrimitive.Popup> {
  overlayClassName?: string;
  bodyClassName?: string;
  showOverlay?: boolean;
  showGrabber?: boolean;
  container?: ComponentProps<typeof DrawerPrimitive.Portal>["container"];
}

export function DrawerContent({
  className,
  children,
  overlayClassName,
  bodyClassName,
  showOverlay = true,
  showGrabber = true,
  container,
  ...props
}: DrawerContentProps) {
  return (
    <DrawerPortal container={container}>
      {showOverlay && <DrawerOverlay className={overlayClassName} />}
      <DrawerPrimitive.Viewport
        data-slot="drawer-viewport"
        className="pointer-events-none fixed inset-0 z-50"
      >
        <DrawerPrimitive.Popup
          data-slot="drawer-content"
          className={mergeClassName(POPUP_CLASSES, className)}
          {...props}
        >
          {showGrabber && <DrawerGrabber />}
          <DrawerPrimitive.Content
            data-slot="drawer-body"
            className={cn(
              "flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain",
              bodyClassName,
            )}
          >
            {children}
          </DrawerPrimitive.Content>
        </DrawerPrimitive.Popup>
      </DrawerPrimitive.Viewport>
    </DrawerPortal>
  );
}

export function DrawerHeader({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="drawer-header"
      className={cn(
        "flex flex-col gap-0.5 p-4 group-data-[swipe-direction=down]/drawer-content:text-center group-data-[swipe-direction=up]/drawer-content:text-center md:gap-1.5 md:text-left",
        className,
      )}
      {...props}
    />
  );
}

export function DrawerFooter({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="drawer-footer"
      className={cn("mt-auto flex flex-col gap-2 p-4", className)}
      {...props}
    />
  );
}

export function DrawerTitle({
  className,
  ...props
}: ComponentProps<typeof DrawerPrimitive.Title>) {
  return (
    <DrawerPrimitive.Title
      data-slot="drawer-title"
      className={mergeClassName("font-semibold text-foreground", className)}
      {...props}
    />
  );
}

export function DrawerDescription({
  className,
  ...props
}: ComponentProps<typeof DrawerPrimitive.Description>) {
  return (
    <DrawerPrimitive.Description
      data-slot="drawer-description"
      className={mergeClassName("text-sm text-muted-foreground", className)}
      {...props}
    />
  );
}
`;

const drawerItem: RegistryItem = {
  id: "drawer",
  name: "Drawer (Base UI)",
  description:
    "Bottom/side sheet on Base UI's Drawer with swipe-to-dismiss and snap points, direction-aware via data-swipe-direction.",
  dependencies: [spec(REGISTRY_DEPENDENCY_SPECS.baseUiReact)],
  files: [{ target: "src/components/ui/drawer.tsx", content: CONTENT }],
};

export default drawerItem;
