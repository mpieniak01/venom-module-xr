"use client";

import { useEffect, useRef, useState } from "react";
import { collectQuestScene, startFailure } from "./spatial-capture-session";
import { captureMessage, spatialCaptureLabels, type CaptureStage } from "./spatial-capture-labels";
import type { SceneCapture } from "./spatial-capture";

function download(name: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: "application/json" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Quest Browser may process the link asynchronously.
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}

const button = {
  color: "#ebf7ff", background: "#0a1929", border: "1px solid #26465a",
  borderRadius: 10, padding: "12px 18px", fontSize: 18, cursor: "pointer", margin: 6,
};

export function SpatialCapturePanel({ onBack }: { onBack: () => void }) {
  const [labels, setLabels] = useState(() => spatialCaptureLabels("pl"));
  const controller = useRef<AbortController | null>(null);
  const [capability, setCapability] = useState<"checking" | "possible" | "unavailable">("checking");
  const [stage, setStage] = useState<CaptureStage | null>(null);
  const [stageDetail, setStageDetail] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [capture, setCapture] = useState<SceneCapture | null>(null);

  useEffect(() => {
    setLabels(spatialCaptureLabels(document.documentElement.lang));
    let mounted = true;
    const detect = async () => {
      try {
        const supported = window.isSecureContext && await navigator.xr?.isSessionSupported("immersive-ar");
        if (mounted) setCapability(supported ? "possible" : "unavailable");
      } catch {
        if (mounted) setCapability("unavailable");
      }
    };
    void detect();
    return () => {
      mounted = false;
      controller.current?.abort();
      controller.current = null;
    };
  }, []);

  async function start() {
    if (controller.current || capability !== "possible" || !navigator.xr || document.hidden) return;
    const operation = new AbortController();
    controller.current = operation;
    setCapture(null);
    setBusy(true);
    setStage("starting");
    let session: XRSession | null = null;
    try {
      // Required plane detection requests access to the user's Space Setup in Quest Browser.
      // Mesh detection is opportunistic; the actual frame APIs decide what can be exported.
      session = await navigator.xr.requestSession("immersive-ar", {
        requiredFeatures: ["local", "plane-detection"],
        optionalFeatures: ["mesh-detection"],
      });
      if (operation.signal.aborted) return;
      const result = await collectQuestScene(session, operation.signal, (value, detail) => {
        if (!operation.signal.aborted) {
          setStage(value);
          setStageDetail(detail);
        }
      }, labels);
      if (!operation.signal.aborted) setCapture(result);
    } catch (error) {
      if (!operation.signal.aborted) setStage(startFailure(error));
    } finally {
      if (session) await session.end().catch(() => {});
      if (controller.current === operation) {
        controller.current = null;
        setBusy(false);
        if (operation.signal.aborted) setStage("cancelled");
      }
    }
  }

  return (
    <section data-quest-spatial-capture="" style={{
      minHeight: "90vh", background: "#040b14", color: "#ebf7ff",
      padding: "24px 16px", textAlign: "center", fontFamily: "system-ui",
    }}>
      <div style={{ maxWidth: 760, margin: "auto" }}>
        <h1>{labels.title}</h1>
        <p>{labels.setup}</p>
        <p>{labels.instructions}</p>
        <p>{labels.exitHelp}</p><p>{labels.previewHelp}</p><p>{labels.hudControls}</p>
        <p data-spatial-capability={capability}>{labels.capability[capability]}</p>
        <div>
          <button type="button" style={button} data-spatial-start="" disabled={busy || capability !== "possible"}
            onClick={() => void start()}>{labels.start}</button>
          {busy && <button type="button" style={button} onClick={() => controller.current?.abort()}>{labels.cancel}</button>}
          <button type="button" style={button} disabled={busy} onClick={onBack}>{labels.back}</button>
        </div>
        {stage && <p role="status" data-capture-stage={stage}>{captureMessage(labels, stage, stageDetail)}</p>}
        {capture && (
          <section data-spatial-files="">
            <h2>{labels.exportTitle}</h2>
            <p>{labels.exportInfo(capture.layerCount, capture.tracking === "tracked")}</p>
            <button type="button" style={button}
              onClick={() => download(capture.mapId + ".map.json", capture.map)}>{labels.downloadMap}</button>
            <button type="button" style={button}
              onClick={() => download(capture.mapId + ".poses.json", capture.poses)}>{labels.downloadPose}</button>
            {capture.annotations && <button type="button" style={button} onClick={() => download(capture.mapId + ".annotations.json", capture.annotations!)}>{labels.downloadAnnotations}</button>}
            <p>{labels.importHelp}</p>
          </section>
        )}
      </div>
    </section>
  );
}
