"use client";

import { useEffect, useRef, useState } from "react";
import { captureMessage, collectQuestScene, startFailure, type CaptureStage } from "./spatial-capture-session";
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
  const controller = useRef<AbortController | null>(null);
  const [capability, setCapability] = useState<"checking" | "possible" | "unavailable">("checking");
  const [stage, setStage] = useState<CaptureStage | null>(null);
  const [stageDetail, setStageDetail] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [capture, setCapture] = useState<SceneCapture | null>(null);

  useEffect(() => {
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
      });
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
        <h1>Venom XR · Mapa przestrzenna</h1>
        <p>Uzupełnij Space Setup w ustawieniach Questa. Następnie zaakceptuj dostęp do danych przestrzennych w Quest Browser.</p>
        <p>W goglach naciśnij spust raz, aby pobrać aktualnie wykryte powierzchnie lub siatkę oraz pozycję headsetu.
          Ponowne naciśnięcie po udanym odczycie kończy sesję i udostępnia pliki.</p>
        <p>Wyjście systemowym menu przed zakończeniem anuluje zapis. Mapa zachowuje lokalny układ WebXR w metrach, a pozycja headsetu pozostaje osobnym plikiem.</p>
        <p data-spatial-capability={capability}>
          {capability === "checking" ? "Sprawdzam obsługę WebXR AR…"
            : capability === "possible" ? "WebXR AR dostępne. Dostęp do sceny zostanie sprawdzony przy wejściu."
              : "Pozyskiwanie sceny niedostępne. Otwórz tę stronę w Quest Browser przez HTTPS."}
        </p>
        <div>
          <button type="button" style={button} data-spatial-start="" disabled={busy || capability !== "possible"}
            onClick={() => void start()}>Rozpocznij pozyskiwanie</button>
          {busy && <button type="button" style={button} onClick={() => controller.current?.abort()}>Anuluj</button>}
          <button type="button" style={button} disabled={busy} onClick={onBack}>Powrót do XR</button>
        </div>
        {stage && <p role="status" data-capture-stage={stage}>{captureMessage(stage, stageDetail)}</p>}
        {capture && (
          <section data-spatial-files="">
            <h2>Eksport lokalny</h2>
            <p>{capture.layerCount} warstw · pozycja headsetu {capture.tracking === "tracked" ? "śledzona" : "ograniczona"} · kwalifikacja pending.</p>
            <button type="button" style={button}
              onClick={() => download(capture.mapId + ".map.json", capture.map)}>Pobierz mapę JSON</button>
            <button type="button" style={button}
              onClick={() => download(capture.mapId + ".poses.json", capture.poses)}>Pobierz pozycję headsetu</button>
            <p>W panelu Vision wybierz sesję pozyskania i zaimportuj plik mapy ze źródłem Quest. Plik pozycji zachowaj do przyszłej kalibracji.</p>
          </section>
        )}
      </div>
    </section>
  );
}
