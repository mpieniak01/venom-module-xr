"use client";

import { useState } from "react";

type XRProbe = { isSessionSupported(mode: string): Promise<boolean> };

export default function XRPage() {
  const [results, setResults] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function check() {
    setBusy(true);
    try {
      const xr = (navigator as Navigator & { xr?: XRProbe }).xr;
      const supported = async (mode: "immersive-vr" | "immersive-ar") => {
        if (!xr) return "—";
        try {
          return (await xr.isSessionSupported(mode)) ? "✓" : "✗";
        } catch {
          return "?";
        }
      };
      setResults({
        "Secure context": window.isSecureContext ? "✓" : "✗",
        WebRTC: typeof RTCPeerConnection === "function" ? "✓" : "✗",
        WebXR: xr ? "✓" : "✗",
        "Immersive VR": await supported("immersive-vr"),
        "Immersive AR": await supported("immersive-ar"),
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-4 p-6">
      <h1 className="text-2xl font-semibold">Venom XR</h1>
      <button className="rounded-lg border px-4 py-2" disabled={busy} onClick={check}>
        {busy ? "…" : "Test WebXR"}
      </button>
      <dl aria-live="polite">
        {Object.entries(results).map(([label, value]) => (
          <div className="flex max-w-sm justify-between py-1" key={label}>
            <dt>{label}</dt><dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
