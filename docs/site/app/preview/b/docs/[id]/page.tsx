import { Part } from "@/components/preview/b-kit";
import { Docs } from "@/components/preview/base";
import { PACKAGES } from "@/components/preview/data";
export const dynamicParams = false;
export const generateStaticParams = () => PACKAGES.map((p) => ({ id: p.id }));
export default async function P({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <Docs dir="b" id={id} art={<Part id={id} size={104} />} />;
}
