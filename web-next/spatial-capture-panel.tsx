"use client";

import { useEffect, useRef, useState } from "react";
import { collectQuestScene, startFailure, type CaptureDiagnostics } from "./spatial-capture-session";
import { captureMessage, spatialCaptureLabels, type CaptureStage } from "./spatial-capture-labels";
import { QuestScanTransfer, TransferError, mapReceipt, requestQuestPairing, type MapReceipt, type Progress } from "./spatial-scan-transfer";
import { connectionLabel, transferLabels, type ConnectionState } from "./spatial-transfer-labels";
import type { SceneCapture } from "./spatial-capture";
import { scanGuide, scanStep } from "./scan-guide";
import { drawScanPad } from "./touch-shape";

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
  const [guide, setGuide] = useState(() => scanGuide("pl"));
  const padPreview = useRef<HTMLCanvasElement>(null);
  const [words, setWords] = useState(() => transferLabels("pl"));
  const controller = useRef<AbortController | null>(null);
  const transfer = useRef<QuestScanTransfer | null>(null);
  const autoPair = useRef<AbortController | null>(null);
  const captureRef = useRef<SceneCapture | null>(null);
  const autoCredentials = useRef<{sessionId: string; token: string} | null>(null);
  const pairingCodeRef = useRef('');
  const [pairingCode, setPairingCode] = useState('');
  const [autoPairState, setAutoPairState] = useState<"idle" | "waiting" | "failed">("idle");
  const connection = useRef<ConnectionState>("manual");
  const [connectionState, setConnectionState] = useState<ConnectionState>("manual");
  const [showConnection, setShowConnection] = useState(false);
  const [sessionId, setSessionId] = useState("");
  const [token, setToken] = useState("");
  const [sentBytes, setSentBytes] = useState<[number,number]>([0,0]);
  const [capability, setCapability] = useState<"checking" | "possible" | "unavailable">("checking");
  const [stage, setStage] = useState<CaptureStage | null>(null);
  const [diagnostics, setDiagnostics] = useState<CaptureDiagnostics | null>(null);
  const [roomCaptured, setRoomCaptured] = useState(false);
  const [busy, setBusy] = useState(false);
  const [capture, setCapture] = useState<SceneCapture | null>(null);
  const [receipt, setReceipt] = useState<MapReceipt | null>(null);

  function changeConnection(value: ConnectionState) {
    connection.current = value;
    setConnectionState(value);
  }
  function showError(error: unknown) {
    changeConnection(error instanceof TransferError ? error.issue : "failed");
  }
  useEffect(() => {
    setLabels(spatialCaptureLabels(document.documentElement.lang));
    setGuide(scanGuide(document.documentElement.lang));
    setWords(transferLabels(document.documentElement.lang));
    const requested = new URLSearchParams(location.search).get("session") ?? "";
    if (/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(requested)) {
      setSessionId(requested);
    }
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
      autoPair.current?.abort();
      autoPair.current = null;
    };
  }, []);
  useEffect(() => {
    const ctx = padPreview.current?.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, 400, 200);
    ctx.save(); drawScanPad(ctx, true, []); ctx.restore();
    ctx.save(); ctx.translate(200, 0); drawScanPad(ctx, false, ["trigger", "grip"]); ctx.restore();
  }, []);

  function disconnect() {
    transfer.current?.dispose();
    transfer.current = null;
    setToken("");
    setSentBytes([0,0]);
    setReceipt(null);
    changeConnection("manual");
  }
  async function pair(id = sessionId.trim(), secret = token.trim(), automatic = false) {
    if ((!automatic && busy) || transfer.current || connection.current === "pairing" || connection.current === "uploading") return false;
    if (!automatic) { autoPair.current?.abort(); autoPair.current = null; autoCredentials.current = null; pairingCodeRef.current = ""; setAutoPairState("idle"); }
    disconnect();
    let client;
    try {
      client = new QuestScanTransfer(id, secret);
      transfer.current = client;
      changeConnection("pairing");
      const view = await client.pair();
      if (transfer.current !== client) return false;
      if (view.transfer.committed_sha256) {
        if (captureRef.current) {
          // A retained local capture must match the previously received bytes.
          const verified = await client.upload(captureRef.current, () => {});
          if (transfer.current !== client) return false;
          const next = mapReceipt(verified);
          setReceipt(next);
          changeConnection(next.status);
        } else {
          const next = mapReceipt(view);
          setReceipt(next);
          changeConnection(next.status);
        }
      } else {
        changeConnection("paired");
        report({status:"ready"});
        if (automatic && captureRef.current) void upload(captureRef.current);
      }
      return true;
    } catch (error) {
      if (!client || transfer.current === client) {
        transfer.current?.dispose();
        transfer.current = null;
        showError(error);
      }
      return false;
    }
  }
  async function autoConnect() {
    if (autoPair.current || transfer.current) return;
    const request = new AbortController();
    autoPair.current = request;
    pairingCodeRef.current = "";
    setPairingCode("");
    setAutoPairState("waiting");
    try {
      const credentials = autoCredentials.current ?? await requestQuestPairing(request.signal, code => {
        if (!request.signal.aborted) {
          pairingCodeRef.current = code;
          setPairingCode(code);
        }
      });
      if (request.signal.aborted) return;
      pairingCodeRef.current = "";
      autoCredentials.current = credentials;
      const connected = await pair(credentials.sessionId, credentials.token, true);
      if (request.signal.aborted) return;
      if (connected || connection.current !== "network") autoCredentials.current = null;
      setAutoPairState(connected ? "idle" : "failed");
    } catch {
      if (!request.signal.aborted) { pairingCodeRef.current = ""; setAutoPairState("failed"); }
    } finally {
      if (autoPair.current === request) autoPair.current = null;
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
    if (!client || ["pairing", "uploading"].includes(connection.current)) return;
    changeConnection("uploading");
    setSentBytes([0,0]);
    try {
      const confirmed = await client.upload(value,(sent,total) => {
        if (transfer.current === client) setSentBytes([sent,total]);
      });
      if (transfer.current === client) {
        const next = mapReceipt(confirmed);
        setReceipt(next);
        changeConnection(next.status);
      }
    } catch (error) {
      if (transfer.current === client) showError(error);
    }
  }
  async function start() {
    if (controller.current || capability !== "possible" || !navigator.xr || document.hidden ||
        ["pairing","uploading","pending","published"].includes(connection.current)) return;
    const operation = new AbortController();
    controller.current = operation;
    captureRef.current = null;
    setCapture(null);
    setRoomCaptured(false);
    setDiagnostics(null);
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
      if (!transfer.current) void autoConnect();
      result = await collectQuestScene(session, operation.signal, (value) => {
        if (!operation.signal.aborted) {
          setStage(value);
          if (value === "captured") setRoomCaptured(true);
        }
      }, labels, guide, report, () => pairingCodeRef.current ? words.autoWaiting + " " + pairingCodeRef.current : "", value => {
        if (!operation.signal.aborted) setDiagnostics(value);
      });
      if (!operation.signal.aborted) { captureRef.current = result; setCapture(result); }
    } catch (error) {
      if (!operation.signal.aborted) setStage(startFailure(error));
    } finally {
      if (session) await session.end().catch(() => {});
      if (controller.current === operation) {
        controller.current = null;
        setBusy(false);
        if (operation.signal.aborted) setStage("cancelled");
        if (operation.signal.aborted || !result) {
          setRoomCaptured(false);
          autoPair.current?.abort();
          autoPair.current = null;
          pairingCodeRef.current = "";
          setAutoPairState("idle");
          report({status:"paused",reason:"quest_capture_ended"});
        }
      }
    }
    if (result && !operation.signal.aborted && ["paired","network"].includes(connection.current)) void upload(result);
  }

  const pairing = connectionState === "pairing";
  const uploading = connectionState === "uploading";
  const committed = ["pending","published"].includes(connectionState);
  const receiptPath = receipt ? `/vision?map=${encodeURIComponent(receipt.mapId)}&revision=${encodeURIComponent(receipt.revision)}` : "";
  const locked = busy || pairing || uploading;
  const step = scanStep(stage, roomCaptured);
  const canStart = !locked && !committed && !(transfer.current && capture) && capability === "possible";
  return (
    <section data-quest-spatial-capture="" data-spatial-stage={stage ?? "idle"}
      data-spatial-tracking={diagnostics?.tracking ?? "unavailable"}
      data-spatial-planes={diagnostics?.planes ?? "unavailable"}
      data-spatial-meshes={diagnostics?.meshes ?? "unavailable"}
      data-spatial-accepted={diagnostics?.accepted ?? 0} style={{
      minHeight: "90vh", background: "#040b14", color: "#ebf7ff",
      padding: "24px 16px", textAlign: "center", fontFamily: "system-ui",
    }}>
      <div style={{ maxWidth: 760, margin: "auto" }}>
        <h1 style={{ fontSize: 26, fontWeight: 700, marginBottom: 16 }}>{labels.title}</h1>
        <ol style={{ display: "grid", gap: 8, padding: 0, listStyle: "none", textAlign: "left" }}>
          {guide.steps.map((name, index) => <li key={name} aria-current={index + 1 === step ? "step" : undefined}
            style={{ border: `1px solid ${index + 1 === step ? "#61f1cf" : "#26465a"}`, borderRadius: 10, padding: 12 }}>
            <strong style={{ color: index + 1 === step ? "#61f1cf" : "#ebf7ff" }}>{index + 1}/3 · {name}</strong>
            <div style={{ marginTop: 4 }}>{guide.descriptions[index]}</div>
          </li>)}
        </ol>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "center", gap: 12 }}>
          <canvas ref={padPreview} width={400} height={200} aria-label={[guide.room, guide.point, guide.finish, guide.pause, guide.undo, guide.labels].join(". ")}
            style={{ width: "min(100%, 290px)", height: "auto" }} />
          <div style={{ textAlign: "left", display: "grid", gap: 6 }}>
            {[guide.room, guide.point, guide.finish, guide.setup].map(action => <span key={action}>{action}</span>)}
          </div>
        </div>
        {capability !== "possible" && <p style={{ color: "#ffc687" }}>{labels.capability[capability]}</p>}
        <div data-spatial-capability={capability} style={{ margin: "12px 0 18px" }}>
          <button type="button" style={{ ...button, background: "#61f1cf", color: "#071728", fontWeight: 700,
            opacity: canStart ? 1 : .45, cursor: canStart ? "pointer" : "default" }} data-spatial-start="" disabled={!canStart}
            onClick={() => void start()}>{labels.start}</button>
          {busy && <button type="button" style={button} onClick={() => controller.current?.abort()}>{labels.cancel}</button>}
          <button type="button" style={button} disabled={locked} onClick={onBack}>{labels.back}</button>
        </div>
        {autoPairState === "waiting" && <p role="status">{words.autoWaiting} {pairingCode && <strong data-pairing-code>{pairingCode}</strong>}</p>}
        {autoPairState === "failed" && !transfer.current && <div role="status">
          <p>{words.autoFailed}</p>
          <button type="button" style={button} onClick={() => void autoConnect()}>{words.autoRetry}</button>
        </div>}
        <details open={showConnection} onToggle={event => setShowConnection(event.currentTarget.open)}
          style={{ marginBottom: 16, border: "1px solid #26465a", borderRadius: 10, padding: 12 }}>
          <summary style={{ cursor: "pointer", textAlign: "left", fontWeight: 600 }}>{words.advanced}
            {!showConnection && connectionState !== "manual" && " · " + connectionLabel(words, connectionState)}
          </summary>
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
        </details>
        {connectionState !== "manual" && <p data-scan-connection={connectionState} role="status">{connectionLabel(words, connectionState)}
          {sentBytes[1] > 0 && " · " + Math.floor(100 * sentBytes[0] / sentBytes[1]) + "%"}</p>}
        {stage && <p role="status" data-capture-stage={stage}>{captureMessage(labels, stage)}</p>}
        {receipt && <section data-scan-receipt="" style={{ border: "1px solid #61f1cf", borderRadius: 10, padding: 14, marginBottom: 16 }}>
          <h2>{words.receipt}</h2>
          <p>{receipt.status === "pending" ? words.handoffPending : words.handoffPublished}</p>
          <dl style={{ display: "grid", gap: 4, overflowWrap: "anywhere" }}>
            <dt>{words.session}</dt><dd data-receipt-session="">{receipt.sessionId}</dd>
            <dt>{words.mapId}</dt><dd data-receipt-map="">{receipt.mapId}</dd>
            <dt>{words.revision}</dt><dd data-receipt-revision="">{receipt.revision}</dd>
          </dl>
          <p data-receipt-path="" style={{ overflowWrap: "anywhere" }}>{receiptPath}</p>
          {receipt.status === "published" && location.port !== "39463" && <a href={receiptPath} style={button}>
            {words.openMap}</a>}
          <button type="button" style={button} onClick={onBack}>{labels.back}</button>
        </section>}
        {capture && (
          <section data-spatial-files="">
            <h2>{labels.exportTitle}</h2>
            <p>{labels.exportInfo(capture.mapId)}</p>
            {transfer.current && !committed && <button type="button" style={button} data-scan-upload disabled={pairing || uploading}
              onClick={() => void upload(capture)}>{words.retry}</button>}
            <button type="button" style={button}
              onClick={() => download(capture.mapId + ".map.json", capture.map)}>{labels.downloadMap}</button>
            <button type="button" style={button}
              onClick={() => download(capture.mapId + ".poses.json", capture.poses)}>{labels.downloadPose}</button>
            {capture.annotations && <button type="button" style={button} onClick={() => download(capture.mapId + ".annotations.json", capture.annotations!)}>{labels.downloadAnnotations}</button>}
            <p>{labels.importHelp}</p>
            {capture.annotations && <p>{words.annotationsHandoff}</p>}
          </section>
        )}
      </div>
    </section>
  );
}
