"use client";

import { cn, FOCUS_OUTLINE_CLASS, RING_WIDTH_CLASSES } from "@anbase/ui";
import { Info } from "lucide-react";
import {
  type ComponentProps,
  type ComponentType,
  type FocusEvent,
  forwardRef,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { CopyButton } from "./copy-button";
import type {
  JsonCodeBlockLabels,
  JsonRevealSurface,
  JsonRevealTrigger,
  JsonTruncateIndicator,
  ResolvedJsonReveal,
} from "./json-code-block-options";
import { JSON_TOKEN_COLOR } from "./lib/json-highlight";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";
import { Tooltip } from "./tooltip";

export const JSON_ELLIPSIS = "…";
const QUOTE = '"';

const STRING_STYLE = { color: JSON_TOKEN_COLOR.str };

const INDICATOR_PARTS: Record<
  JsonTruncateIndicator,
  { ellipsis: boolean; icon: boolean }
> = {
  ellipsis: { ellipsis: true, icon: false },
  icon: { ellipsis: false, icon: true },
  both: { ellipsis: true, icon: true },
};

const FLOATING_CONTENT_CLASSES: Record<JsonRevealSurface, string> = {
  tooltip: "w-auto max-w-sm px-3 py-1.5 font-mono text-xs",
  popover: "w-auto max-w-md font-mono text-xs",
  inline: "",
};

const CONTROL_CLASSES = `cursor-pointer rounded-sm text-left ${RING_WIDTH_CLASSES.focusVisible} focus-visible:ring-ring ${FOCUS_OUTLINE_CLASS}`;

export interface JsonValueRevealProps {
  /** The kept head of the value, JSON-encoded without its closing quote. */
  head: string;
  /** The whole value, decoded. */
  full: string;
  /** The whole value as it appears in the JSON text. */
  encoded: string;
  path: string;
  indicator: JsonTruncateIndicator;
  icon?: ReactNode;
  reveal: ResolvedJsonReveal;
  labels: JsonCodeBlockLabels;
  expanded: boolean;
  onToggle: () => void;
}

function ShortenedText({
  head,
  indicator,
  icon,
}: Pick<JsonValueRevealProps, "head" | "indicator" | "icon">) {
  const parts = INDICATOR_PARTS[indicator];
  return (
    <>
      <span style={STRING_STYLE}>
        {head}
        {parts.ellipsis && JSON_ELLIPSIS}
        {QUOTE}
      </span>
      {parts.icon && (
        <span
          aria-hidden="true"
          className="ml-1 inline-flex self-center text-muted-foreground"
        >
          {icon ?? <Info className="size-3" />}
        </span>
      )}
    </>
  );
}

type RevealButtonProps = ComponentProps<"button"> &
  Pick<JsonValueRevealProps, "head" | "indicator" | "icon" | "labels">;

const RevealButton = forwardRef<HTMLButtonElement, RevealButtonProps>(
  ({ head, indicator, icon, labels, className, ...props }, ref) => (
    <button
      ref={ref}
      type="button"
      className={cn(CONTROL_CLASSES, className)}
      {...props}
    >
      <ShortenedText head={head} indicator={indicator} icon={icon} />
      <span className="sr-only">{labels.reveal}</span>
    </button>
  ),
);
RevealButton.displayName = "RevealButton";

function FullValue({
  full,
  path,
  reveal,
}: Pick<JsonValueRevealProps, "full" | "path" | "reveal">) {
  return (
    <div
      className="overflow-auto whitespace-pre-wrap break-words"
      style={{ maxHeight: reveal.maxHeight }}
    >
      {reveal.renderValue ? reveal.renderValue(full, path) : full}
    </div>
  );
}

function CopyValue({
  full,
  labels,
}: Pick<JsonValueRevealProps, "full" | "labels">) {
  return (
    <CopyButton
      text={full}
      iconOnly
      size="icon-xs"
      label={labels.copyValue}
      copiedLabel={labels.copied}
      className="shrink-0"
    />
  );
}

function FloatingBody(props: JsonValueRevealProps) {
  return (
    <div className="flex items-start gap-2">
      <FullValue {...props} />
      {props.reveal.copyValue && (
        <CopyValue full={props.full} labels={props.labels} />
      )}
    </div>
  );
}

function shortenedParts({
  head,
  indicator,
  icon,
  labels,
}: JsonValueRevealProps) {
  return { head, indicator, icon, labels };
}

function StaticReveal({ head, indicator, icon }: JsonValueRevealProps) {
  return <ShortenedText head={head} indicator={indicator} icon={icon} />;
}

// A tooltip's content is not interactive (WAI-ARIA tooltip pattern), so the
// hover tooltip carries the value alone and never a copy button.
function HoverTooltipReveal(props: JsonValueRevealProps) {
  const { reveal } = props;
  return (
    <Tooltip
      delayDuration={reveal.delay}
      content={<FullValue {...props} />}
      contentClassName={cn(FLOATING_CONTENT_CLASSES.tooltip, reveal.className)}
    >
      <RevealButton {...shortenedParts(props)} />
    </Tooltip>
  );
}

const FOCUSABLE = "button, [href], input, select, textarea, [tabindex]";

function isTouch(event: PointerEvent<HTMLElement>): boolean {
  return event.pointerType === "touch";
}

// A hover card cannot hold a keyboard-reachable control: its content is
// portalled out of the tab order and closes when the trigger blurs. So the
// hover popover is a popover that also peeks on hover and focus, and a press
// (click, Enter, Space) pins it open and moves focus inside, as a click
// popover would.
function useHoverPopover(delay: number, closeDelay: number) {
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const returnFocus = useRef(false);
  const refocusing = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const content = useRef<HTMLDivElement>(null);

  const cancel = () => clearTimeout(timer.current);
  const later = (action: () => void, ms: number) => {
    cancel();
    timer.current = setTimeout(action, ms);
  };
  const show = () => {
    cancel();
    setOpen(true);
  };
  const close = (refocusTrigger: boolean) => {
    cancel();
    returnFocus.current = refocusTrigger;
    setOpen(false);
    setPinned(false);
  };
  const leave = () => {
    if (!pinned) later(() => close(false), closeDelay);
  };

  useEffect(() => () => clearTimeout(timer.current), []);

  useEffect(() => {
    if (!pinned) return;
    const target =
      content.current?.querySelector<HTMLElement>(FOCUSABLE) ?? content.current;
    target?.focus();
  }, [pinned]);

  const triggerProps = {
    onPointerEnter: (event: PointerEvent<HTMLElement>) => {
      if (isTouch(event)) return;
      if (open) cancel();
      else later(show, delay);
    },
    onPointerLeave: leave,
    ref: trigger,
    onFocus: () => {
      if (!refocusing.current) show();
    },
    onBlur: (event: FocusEvent<HTMLElement>) => {
      const into = event.relatedTarget;
      const staysInside =
        into instanceof Node && content.current?.contains(into);
      if (!pinned && !staysInside) close(false);
    },
    onClick: (event: MouseEvent<HTMLElement>) => {
      event.preventDefault();
      if (pinned) {
        close(true);
        return;
      }
      show();
      setPinned(true);
    },
  };

  const contentProps = {
    ref: content,
    onPointerEnter: cancel,
    onPointerLeave: leave,
    onOpenAutoFocus: (event: Event) => event.preventDefault(),
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault();
      if (!returnFocus.current) return;
      // Handing focus back after a dismiss must not count as a fresh focus,
      // or the peek reopens what Escape just closed.
      refocusing.current = true;
      trigger.current?.focus();
      refocusing.current = false;
    },
  };

  const onOpenChange = (next: boolean) => {
    if (!next) close(pinned);
  };

  return { open, onOpenChange, triggerProps, contentProps };
}

function HoverPopoverReveal(props: JsonValueRevealProps) {
  const { reveal } = props;
  const { open, onOpenChange, triggerProps, contentProps } = useHoverPopover(
    reveal.delay,
    reveal.closeDelay,
  );
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <RevealButton {...shortenedParts(props)} {...triggerProps} />
      </PopoverTrigger>
      <PopoverContent
        {...contentProps}
        className={cn(FLOATING_CONTENT_CLASSES.popover, reveal.className)}
      >
        <FloatingBody {...props} />
      </PopoverContent>
    </Popover>
  );
}

function ClickReveal(props: JsonValueRevealProps) {
  const { reveal } = props;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <RevealButton {...shortenedParts(props)} />
      </PopoverTrigger>
      <PopoverContent
        className={cn(
          FLOATING_CONTENT_CLASSES[reveal.surface],
          reveal.className,
        )}
      >
        <FloatingBody {...props} />
      </PopoverContent>
    </Popover>
  );
}

// The control the reader pressed unmounts on toggle, so focus follows it to
// the control that replaced it rather than dropping to the document body.
function useFocusAfterToggle() {
  const toggled = useRef(false);
  return {
    focusIfToggled: (node: HTMLButtonElement | null) => {
      if (!node || !toggled.current) return;
      toggled.current = false;
      node.focus();
    },
    markToggled: () => {
      toggled.current = true;
    },
  };
}

function InlineReveal(props: JsonValueRevealProps) {
  const { encoded, full, path, reveal, labels, expanded, onToggle } = props;
  const { focusIfToggled, markToggled } = useFocusAfterToggle();
  const toggle = () => {
    markToggled();
    onToggle();
  };

  if (!expanded) {
    return (
      <RevealButton
        {...shortenedParts(props)}
        ref={focusIfToggled}
        aria-expanded={false}
        onClick={toggle}
      />
    );
  }

  return (
    <>
      {reveal.renderValue ? (
        reveal.renderValue(full, path)
      ) : (
        <span style={STRING_STYLE}>{encoded}</span>
      )}
      <button
        ref={focusIfToggled}
        type="button"
        aria-expanded
        onClick={toggle}
        className={cn(
          CONTROL_CLASSES,
          "ml-2 shrink-0 text-muted-foreground hover:text-foreground",
        )}
      >
        {labels.collapse}
      </button>
      {reveal.copyValue && <CopyValue full={full} labels={labels} />}
    </>
  );
}

const REVEALS: Record<
  JsonRevealTrigger,
  Record<JsonRevealSurface, ComponentType<JsonValueRevealProps>>
> = {
  hover: {
    tooltip: HoverTooltipReveal,
    popover: HoverPopoverReveal,
    inline: InlineReveal,
  },
  click: { tooltip: ClickReveal, popover: ClickReveal, inline: InlineReveal },
  none: { tooltip: StaticReveal, popover: StaticReveal, inline: StaticReveal },
};

export function JsonValueReveal(props: JsonValueRevealProps) {
  const Reveal = REVEALS[props.reveal.trigger][props.reveal.surface];
  return <Reveal {...props} />;
}
