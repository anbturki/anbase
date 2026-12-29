import { notFound } from "next/navigation";
import { ImageResponse } from "next/og";
import { ShareImage } from "@/components/share-image";
import { SHARE_IMAGE_SIZE } from "@/lib/metadata";
import { ENTRIES, findPackage, PACKAGES } from "@/lib/packages";
import { startCommand } from "@/lib/shared";
import { getPageImageUrl, source } from "@/lib/source";

export const revalidate = false;

export async function GET(
  _req: Request,
  { params }: RouteContext<"/og/docs/[...slug]">,
) {
  const { slug } = await params;
  const page = source.getPage(slug.slice(0, -1));
  if (!page) notFound();

  const id = page.slugs.at(-1);
  const entry = ENTRIES.find((candidate) => candidate.id === id);
  const pkg = findPackage(id ?? "");

  return new ImageResponse(
    <ShareImage
      title={entry?.name ?? "Docs"}
      text={entry?.text ?? `Reference for ${PACKAGES.length} packages`}
      command={pkg ? `bun add @anbase/${pkg.id}` : startCommand}
    />,
    SHARE_IMAGE_SIZE,
  );
}

export function generateStaticParams() {
  return source.getPages().map((page) => ({
    lang: page.locale,
    slug: getPageImageUrl(page).segments,
  }));
}
