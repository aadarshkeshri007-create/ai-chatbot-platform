import { ImageResponse } from "next/og";

export const alt = "SupportAI — Grounded AI support with citations and human handoff";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          backgroundColor: "#0f1116",
          color: "#f6f7f9",
          padding: "72px 84px",
          fontFamily: "system-ui, -apple-system, sans-serif",
          borderTop: "8px solid #2451b8",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "18px" }}>
          <div
            style={{
              width: "54px",
              height: "54px",
              borderRadius: "14px",
              backgroundColor: "#2451b8",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: "26px",
              fontWeight: 700,
              color: "#ffffff",
            }}
          >
            S
          </div>
          <span style={{ fontSize: "28px", fontWeight: 600, letterSpacing: "-0.02em" }}>
            SupportAI
          </span>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "20px", maxWidth: "920px" }}>
          <div
            style={{
              fontSize: "64px",
              fontWeight: 600,
              lineHeight: 1.08,
              letterSpacing: "-0.03em",
              color: "#ffffff",
            }}
          >
            AI support grounded in your own docs.
          </div>
          <div
            style={{
              fontSize: "26px",
              lineHeight: 1.4,
              color: "#a7b1c4",
            }}
          >
            Exact source citations, human handoff inbox, and n8n lead capture in one embeddable widget.
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "16px", fontSize: "19px", color: "#8cb2ff" }}>
          <span>Cited answers</span>
          <span style={{ color: "#3d4557" }}>•</span>
          <span>Live handoffs</span>
          <span style={{ color: "#3d4557" }}>•</span>
          <span>Webhook lead sync</span>
        </div>
      </div>
    ),
    { ...size },
  );
}
