import { ImageResponse } from "next/og";
import { SHARE_IMAGE_SIZE } from "@/lib/metadata";
import { appName, siteOrigin, startCommand } from "@/lib/shared";

export const revalidate = false;

export function GET() {
  return new ImageResponse(
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        width: "100%",
        height: "100%",
        padding: 80,
        backgroundColor: "#0c0c0c",
        color: "#fafafa",
      }}
    >
      <div style={{ display: "flex", fontSize: 44, fontWeight: 600 }}>
        {appName}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>
        <div
          style={{
            display: "flex",
            fontSize: 68,
            lineHeight: 1.1,
          }}
        >
          TypeScript full-stack framework for AI coding agents
        </div>
        <div style={{ display: "flex", fontSize: 34, color: "#a3a3a3" }}>
          Packages for auth, data, storage and UI, plus a CLI
        </div>
      </div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          fontSize: 30,
        }}
      >
        <div
          style={{
            display: "flex",
            backgroundColor: "#1f1f1f",
            borderRadius: 14,
            padding: "18px 28px",
          }}
        >
          {startCommand}
        </div>
        <div style={{ display: "flex", color: "#a3a3a3" }}>
          {new URL(siteOrigin).host}
        </div>
      </div>
    </div>,
    SHARE_IMAGE_SIZE,
  );
}
