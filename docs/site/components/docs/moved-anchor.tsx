"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Sections became pages: an old `#section` link moves on to its page. */
export function MovedAnchor({ to }: { to: Record<string, string> }) {
  const router = useRouter();

  useEffect(() => {
    function follow() {
      const href = to[decodeURIComponent(location.hash.slice(1))];
      if (href) router.replace(href);
    }
    follow();
    addEventListener("hashchange", follow);
    return () => removeEventListener("hashchange", follow);
  }, [router, to]);

  return null;
}
