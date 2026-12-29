import Link from "next/link";
import { appName, docsRoute, githubUrl } from "@/lib/shared";
import { Mark } from "./mark";
import { SearchButton } from "./search-button";
import { ThemeToggle } from "./theme-toggle";

export function Header() {
  return (
    <header className="flex h-14 shrink-0 items-center gap-4 px-4 text-[15px] font-semibold md:gap-5 md:px-8">
      <Link
        href="/"
        className="mr-auto flex items-center gap-2 text-xl font-extrabold tracking-tight"
      >
        <Mark />
        {appName}
      </Link>
      <Link href={docsRoute} className="hover:text-link">
        Docs
      </Link>
      <a href={githubUrl} className="hover:text-link">
        GitHub
      </a>
      <SearchButton />
      <ThemeToggle />
    </header>
  );
}
