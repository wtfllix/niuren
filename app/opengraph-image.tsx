import { ImageResponse } from "next/og";
import { copy } from "@/lib/copy";

export const alt = copy.openGraphImage.alt;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "#e9e0cd",
        color: "#283128",
        fontFamily: "serif",
        padding: 72,
      }}
    >
      <div style={{ width: "100%", height: "100%", border: "4px solid #283128", borderRadius: 32, display: "flex", flexDirection: "column", justifyContent: "center", padding: 80, position: "relative" }}>
        <div style={{ color: "#956b2f", fontSize: 24, letterSpacing: 8 }}>{copy.openGraphImage.kicker}</div>
        <div style={{ fontSize: 100, fontWeight: 700, marginTop: 28 }}>{copy.openGraphImage.title}</div>
        <div style={{ fontSize: 38, marginTop: 18 }}>{copy.openGraphImage.subtitle}</div>
        <div style={{ position: "absolute", right: 78, bottom: 70, width: 150, height: 58, border: "3px solid #a94f3e", color: "#a94f3e", transform: "rotate(-8deg)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 26 }}>{copy.openGraphImage.stamp}</div>
      </div>
    </div>,
    size,
  );
}
