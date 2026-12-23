"use client";

import { ScrollArea as ScrollAreaPrimitive } from "radix-ui";

export const ScrollAreaRoot = ScrollAreaPrimitive.Root;
export const ScrollAreaViewport = ScrollAreaPrimitive.Viewport;
export const ScrollAreaScrollbar = ScrollAreaPrimitive.Scrollbar;
export const ScrollAreaThumb = ScrollAreaPrimitive.Thumb;
export const ScrollAreaCorner = ScrollAreaPrimitive.Corner;

export type ScrollAreaRootProps = ScrollAreaPrimitive.ScrollAreaProps;
export type ScrollAreaViewportProps =
  ScrollAreaPrimitive.ScrollAreaViewportProps;
export type ScrollAreaScrollbarProps =
  ScrollAreaPrimitive.ScrollAreaScrollbarProps;
export type ScrollAreaThumbProps = ScrollAreaPrimitive.ScrollAreaThumbProps;
export type ScrollAreaCornerProps = ScrollAreaPrimitive.ScrollAreaCornerProps;
