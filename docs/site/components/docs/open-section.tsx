"use client";
import { usePathname } from "next/navigation";
import { useEffect } from "react";

function openLinkedSection() {
  const id = decodeURIComponent(location.hash.slice(1));
  const target = id ? document.getElementById(id) : null;
  if (!target) return;
  for (
    let section = target.closest("details");
    section;
    section = section.parentElement?.closest("details") ?? null
  ) {
    section.open = true;
  }
  target.scrollIntoView();
}

/** A link to a section opens it, wherever the link was followed from. */
export function OpenLinkedSection() {
  const pathname = usePathname();

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new page has its own linked section.
  useEffect(openLinkedSection, [pathname]);

  useEffect(() => {
    // Clicking a link to the section already in the address changes nothing there.
    function onClick(event: MouseEvent) {
      const link = (event.target as Element).closest?.('a[href*="#"]');
      if (link) setTimeout(openLinkedSection);
    }
    window.addEventListener("hashchange", openLinkedSection);
    document.addEventListener("click", onClick);
    return () => {
      window.removeEventListener("hashchange", openLinkedSection);
      document.removeEventListener("click", onClick);
    };
  }, []);

  return null;
}
