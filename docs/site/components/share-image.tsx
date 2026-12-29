import { appName, siteOrigin } from "@/lib/shared";

// The image renderer reads plain colours only, so these repeat the default theme.
const COLOR = {
  page: "#e0ede7",
  ink: "#0e2c22",
  soft: "#35554a",
  hue: "#0b7a53",
};

/** The picture shown when a page is shared, for `ImageResponse`. */
export function ShareImage({
  title,
  text,
  command,
}: {
  title: string;
  text: string;
  command: string;
}) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        width: "100%",
        height: "100%",
        padding: 72,
        backgroundColor: COLOR.page,
        color: COLOR.ink,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", fontSize: 46 }}>
        <svg width="52" height="52" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="11" fill={COLOR.hue} />
          <path d="M12 12 18 5" stroke="#fff" strokeWidth="3" />
        </svg>
        <div style={{ display: "flex", marginLeft: 18 }}>{appName}</div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
        <div
          style={{
            display: "flex",
            fontSize: 82,
            lineHeight: 1.05,
            letterSpacing: -3,
          }}
        >
          {title}
        </div>
        <div style={{ display: "flex", fontSize: 36, color: COLOR.soft }}>
          {text}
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
            backgroundColor: COLOR.hue,
            color: "#fff",
            borderRadius: 16,
            padding: "18px 28px",
          }}
        >
          {command}
        </div>
        <div style={{ display: "flex", color: COLOR.soft }}>
          {new URL(siteOrigin).host}
        </div>
      </div>
    </div>
  );
}
