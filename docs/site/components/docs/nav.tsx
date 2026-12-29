"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import type { Area } from "@/lib/packages";

const trim = (path: string) => path.replace(/\/$/, "");

export function DocsNav({ areas }: { areas: Area[] }) {
  const path = trim(usePathname());
  const current = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    current.current?.scrollIntoView({ block: "nearest" });
  }, []);

  return (
    <nav aria-label="Docs" className="flex flex-col gap-4 text-sm">
      {areas.map((area) => (
        <div key={area.id}>
          <h2 className="px-2 pb-0.5 font-bold">{area.name}</h2>
          <ul>
            {area.entries.map(({ id, name, href }) => {
              const page = trim(href);
              const active = path === page || path.startsWith(`${page}/`);
              return (
                <li key={id}>
                  <Link
                    ref={active ? current : undefined}
                    href={href}
                    aria-current={active ? "page" : undefined}
                    className="block rounded-md px-2 py-1 text-soft hover:text-ink aria-[current]:bg-primary aria-[current]:text-primary-foreground"
                  >
                    {name}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
