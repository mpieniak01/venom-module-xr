"use client";

import { useEffect, useRef, useState } from "react";
import { collectQuestScene, startFailure } from "./spatial-capture-session";
import { captureMessage, spatialCaptureLabels, type CaptureStage } from "./spatial-capture-labels";
import { QuestScanTransfer, TransferError, type Progress } from "./spatial-scan-transfer";
import { connectionLabel, transferLabels, type ConnectionState } from "./spatial-transfer-labels";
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
const input = {...button, cursor:"text", width:"min(95%, 400px)"};

export function SpatialCapturePanel({ onBack }: { onBack: () => void }) {
  const [labels, setLabels] = useState(() => spatialCaptureLabels("pl"));
  const [words, setWords] = useState(() => transferLabels("pl"));
  const controller = useRef<AbortController | null>(null);
  const transfer = useRef<QuestScanTransfer | null>(null);
  const connection = useRef<ConnectionState>("manual");
  const [connectionState, setConnectionState] = useState<ConnectionState>("manual");
  const [sessionId, setSessionId] = useState("");
  const [token, setToken] = useState("");
  const [sentBytes, setSentBytes] = useState<[number,number]>([0,0]);
  const [capability, setCapability] = useState<"checking" | "possible" | "unavailable">("checking");
  const [stage, setStage] = useState<CaptureStage | null>(null);
  const [stageDetail, setStageDetail] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [capture, setCapture] = useState<SceneCapture | null>(null);

  function changeConnection(value: ConnectionState) {
    connection.current = value;
    setConnectionState(value);
  }
  function showError(error: unknown) {
    changeConnection(error instanceof TransferError ? error.issue : "failed");
  }
  useEffect(() => {
    setLabels(spatialCaptureLabels(document.documentElement.lang));
    setWords(transferLabels(document.documentElement.lang));
    const requested = new URLSearchParams(location.search).get("session") ?? "";
    if (/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(requested)) setSessionId(requested);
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
      transfer.current?.dispose();
      transfer.current = null;
    };
  }, []);

  function disconnect() {
    transfer.current?.dispose();
    transfer.current = null;
    setToken("");
    setSentBytes([0,0]);
    changeConnection("manual");
  }
  async function pair() {
    if (busy || connection.current === "pairing" || connection.current === "uploading") return;
    disconnect();
    let client;
    try {
      client = new QuestScanTransfer(sessionId.trim(), token.trim());
      transfer.current = client;
      changeConnection("pairing");
      const view = await client.pair();
      if (transfer.current !== client) return;
      if (view.transfer.committed_sha256 && !capture) {
        throw new TransferError("conflict");
      }
      changeConnection("paired");
      if (!view.transfer.committed_sha256) report({status:"ready"});
    } catch (error) {
      if (!client || transfer.current === client) {
        transfer.current?.dispose();
        transfer.current = null;
        showError(error);
      }
    }
  }
  function report(progress: Progress) {
    const client = transfer.current;
    if (!client) return;
    client.report(progress,error => { if (transfer.current === client && connection.current !== "uploading") showError(error); }, () => {
      if (transfer.current === client && connection.current === "network") changeConnection("paired");
    });
  }
  async function upload(value: SceneCapture) {
    const client = transfer.current;
    if (!client || connection.current === "uploading") return;
    changeConnection("uploading");
    setSentBytes([0,0]);
    try {
      const confirmed = await client.upload(value,(sent,total) => {
        if (transfer.current === client) setSentBytes([sent,total]);
      });
      if (transfer.current === client) changeConnection(confirmed.status === "published" ? "published" : "pending");
    } catch (error) {
      if (transfer.current === client) showError(error);
    }
  }
  async function start() {
    if (controller.current || capability !== "possible" || !navigator.xr || document.hidden ||
        ["pairing","uploading","pending","published"].includes(connection.current)) return;
    const operation = new AbortController();
    controller.current = operation;
    setCapture(null);
    setBusy(true);
    setStage("starting");
    let session: XRSession | null = null;
    let result: SceneCapture | null = null;
    try {
      // Required plane detection requests access to the user's Space Setup in Quest Browser.
      // Mesh detection is opportunistic; the actual frame APIs decide what can be exported.
      session = await navigator.xr.requestSession("immersive-ar", {
        requiredFeatures: ["local", "plane-detection"],
        optionalFeatures: ["mesh-detection"],
      });
      if (operation.signal.aborted) return;
      result = await collectQuestScene(session, operation.signal, (value, detail) => {
        if (!operation.signal.aborted) {
          setStage(value);
          setStageDetail(detail);
        }
      }, labels, transfer.current ? report : undefined, () => connectionLabel(words, connection.current));
      if (!operation.signal.aborted) setCapture(result);
    } catch (error) {
      if (!operation.signal.aborted) setStage(startFailure(error));
    } finally {
      if (session) await session.end().catch(() => {});
      if (controller.current === operation) {
        controller.current = null;
        setBusy(false);
        if (operation.signal.aborted) setStage("cancelled");
        if (operation.signal.aborted || !result) report({status:"paused",reason:"quest_capture_ended"});
      }
    }
    if (result && !operation.signal.aborted) void upload(result);
  }

  const pairing = connectionState === "pairing";
  const uploading = connectionState === "uploading";
  const committed = ["pending","published"].includes(connectionState);
  const locked = busy || pairing || uploading;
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
        <section>
          <h2>{words.title}</h2>
          <p>{words.instructions}</p>
          <div>
            <label>{words.session}<br/><input style={input} data-scan-id value={sessionId} maxLength={64}
              disabled={locked || !!transfer.current} onChange={event => setSessionId(event.target.value)} /></label>
            <br/><label>{words.token}<br/><input style={input} data-scan-token type="password" autoComplete="off" value={token}
              maxLength={128} disabled={locked || !!transfer.current} onChange={event => setToken(event.target.value)} /></label>
          </div>
          <button type="button" style={button} data-scan-pair disabled={locked || !!transfer.current || !sessionId || !token}
            onClick={() => void pair()}>{words.pair}</button>
          {(transfer.current || pairing) && <button type="button" style={button} data-scan-disconnect disabled={busy}
            onClick={disconnect}>{words.disconnect}</button>}
          <p data-scan-connection={connectionState} role="status">{connectionLabel(words, connectionState)}
            {sentBytes[1] > 0 && " · " + Math.floor(100 * sentBytes[0] / sentBytes[1]) + "%"}</p>
        </section>
        <p data-spatial-capability={capability}>{labels.capability[capability]}</p>
        <div>
          <button type="button" style={button} data-spatial-start="" disabled={locked || committed || (!!transfer.current && !!capture) || capability !== "possible"}
            onClick={() => void start()}>{labels.start}</button>
          {busy && <button type="button" style={button} onClick={() => controller.current?.abort()}>{labels.cancel}</button>}
          <button type="button" style={button} disabled={locked} onClick={onBack}>{labels.back}</button>
        </div>
        {stage && <p role="status" data-capture-stage={stage}>{captureMessage(labels, stage, stageDetail)}</p>}
        {capture && (
          <section data-spatial-files="">
            <h2>{labels.exportTitle}</h2>
            <p>{labels.exportInfo(capture.layerCount, capture.tracking === "tracked")}</p>
            {transfer.current && !committed && <button type="button" style={button} data-scan-upload disabled={uploading}
              onClick={() => void upload(capture)}>{words.retry}</button>}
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
