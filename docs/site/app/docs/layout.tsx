import { Suspense } from "react";
import { MenuButton, MenuSheet } from "@/components/docs/menu";
import { DocsNav } from "@/components/docs/nav";
import { Header } from "@/components/layout/header";
import { AREAS } from "@/lib/packages";

export default function Layout({ children }: LayoutProps<"/docs">) {
  return (
    <div className="docs-shell flex min-h-0 flex-1 flex-col">
      <Header />
      <div className="px-4 pb-3 md:hidden">
        <MenuButton />
        <Suspense>
          <MenuSheet>
            <DocsNav areas={AREAS} />
          </MenuSheet>
        </Suspense>
      </div>
      <div className="grid min-h-0 flex-1 px-4 md:grid-cols-[13rem_minmax(0,1fr)] md:grid-rows-[minmax(0,1fr)] md:gap-6 md:pl-6 md:pr-4 xl:grid-cols-[13rem_minmax(0,1fr)_14rem]">
        <div className="docs-pane hidden min-h-0 overflow-y-auto overscroll-contain pr-2 pb-10 md:block">
          <DocsNav areas={AREAS} />
        </div>
        {children}
      </div>
    </div>
  );
}
