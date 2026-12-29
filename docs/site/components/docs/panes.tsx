"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useEffect, useRef } from "react";

const PANE =
  "docs-pane min-h-0 min-w-0 outline-none md:overflow-y-auto md:overscroll-contain";
const ITEM = "block py-0.5 leading-snug break-words text-soft hover:text-ink";

export type SideItem = {
  title: string;
  href: string;
  parts?: { title: string; href: string }[];
};

const trim = (path: string) => path.replace(/\/$/, "");

/** The page and the list beside it. Each scrolls by itself from `md` up. */
export function DocsPanes({
  title,
  items,
  children,
}: {
  title: string;
  items: SideItem[];
  children: ReactNode;
}) {
  const article = useRef<HTMLElement>(null);
  const path = trim(usePathname());

  // The window does not scroll here, so the arrow and space keys need the pane focused.
  useEffect(() => {
    if (document.activeElement === document.body) {
      article.current?.focus({ preventScroll: true });
    }
  }, []);

  return (
    <>
      <main ref={article} tabIndex={-1} className={`${PANE} pb-14 md:px-1`}>
        {children}
      </main>
      <aside
        aria-label={title}
        className={`${PANE} hidden pb-10 text-[13.5px] xl:block`}
      >
        <p className="pb-1.5 font-bold">{title}</p>
        {items.map((item) => {
          const active = trim(item.href) === path;
          return (
            <div key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`${ITEM} aria-[current]:text-link`}
              >
                {item.title}
              </Link>
              {active
                ? item.parts?.map((part) => (
                    <a
                      key={part.href}
                      href={part.href}
                      className={`${ITEM} pl-3`}
                    >
                      {part.title}
                    </a>
                  ))
                : null}
            </div>
          );
        })}
      </aside>
    </>
  );
}
