import { ImageResponse } from "next/og";
import { ShareImage } from "@/components/share-image";
import { SHARE_IMAGE_SIZE } from "@/lib/metadata";
import { PACKAGES } from "@/lib/packages";
import { startCommand } from "@/lib/shared";

export const revalidate = false;

export function GET() {
  return new ImageResponse(
    <ShareImage
      title="Full-stack TypeScript, ready for your AI agent"
      text={`${PACKAGES.length} open source packages, a CLI, skills and MCP tools`}
      command={startCommand}
    />,
    SHARE_IMAGE_SIZE,
  );
}
