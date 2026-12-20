"use client";

import { useEffect, useRef, useState } from "react";
import { LoonaMediaSession } from "../../venom-module-loona/web-next/lib/loona-webrtc";
import { traceEntry } from "./entry";
import { lastReport } from "./telemetry";
import { Simulator } from "./controls";
import { drawHUD, width, height, screen } from "./hud";

function resumeVideo(element: HTMLVideoElement | null) {
  if (element?.srcObject && element.paused) {
    void element.play().catch(() => {});
  }
}

export default function XRPage() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const media = useRef<LoonaMediaSession | null>(null);
  const live = useRef(false);
  const session = useRef<XRSession | null>(null);
  const [report, setReport] = useState("");
  const entry = useRef<ReturnType<typeof traceEntry> | null>(null);
  const [pending, setPending] = useState(false);
  const [diagnosis, setDiagnosis] = useState("");
  const [vr, setVR] = useState(false);
  const [camera, setCamera] = useState(false);
  const [message, setMessage] = useState("");
  const [available, setAvailable] = useState(false);
  const [support, setSupport] = useState("Sprawdzam WebXR…");

  useEffect(() => {
    setReport(lastReport());
    let active = true;
    const probe = async (mode: XRSessionMode) =>
      !!(await navigator.xr?.isSessionSupported(mode).catch(() => false));
    void Promise.all([probe("immersive-vr"), probe("immersive-ar")]).then(
      ([v, a]) => {
        if (!active) return;
        setAvailable(v);
        traceEntry()(v ? "ready" : "unsupported");
        setSupport(
          [
            window.isSecureContext
              ? "Bezpieczny kontekst"
              : "Wymagany HTTPS lub localhost",
            "WebRTC " + (window.RTCPeerConnection ? "✓" : "—"),
            "VR " + (v ? "✓" : "—"),
            "AR " + (a ? "✓" : "—"),
          ].join("   ·   "),
        );
      },
    );
    const ctx = canvas.current!.getContext("2d")!;
    drawHUD(ctx, new Simulator(), {}, false, false, 0, 0);
    const cleanup = () => {
      void session.current?.end().catch(() => {});
      media.current?.close();
    };
    const otherClick = (event: MouseEvent) => {
      if (
        session.current ||
        !(event.target instanceof Element) ||
        !canvas.current?.closest("section")?.contains(event.target)
      )
        return;
      if (event.target.closest("[data-xr-enter]")) return;
      traceEntry()(
        event.target.closest("button") ? "camera" : "outside",
        event.isTrusted,
      );
    };
    document.addEventListener("click", otherClick, true);
    const resume = () => {
      if (!document.hidden) resumeVideo(video.current);
    };
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("pagehide", cleanup);
    return () => {
      active = false;
      document.removeEventListener("click", otherClick, true);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("pagehide", cleanup);
      cleanup();
    };
  }, []);

  function toggleCamera() {
    if (media.current) {
      media.current.close();
      return;
    }
    setMessage("");
    const target = canvas.current!;
    const client = new LoonaMediaSession(
      video.current!,
      new Audio(),
      (state) => {
        if (media.current !== client) return;
        live.current = state.hasVideo && state.phase === "connected";
        if (state.phase === "closed") {
          media.current = null;
          setCamera(false);
          setMessage(
            state.issue === "inUse"
              ? "Zamknij podgląd w drugiej karcie i spróbuj ponownie."
              : state.issue
                ? "Brak połączenia. Sprawdź rezerwację Loony i WebRTC."
                : "",
          );
        } else {
          setMessage(live.current ? "" : "Oczekiwanie na obraz z Loony…");
        }
        drawHUD(
          target.getContext("2d")!,
          new Simulator(),
          {},
          live.current,
          false,
          0,
          0,
        );
      },
    );
    media.current = client;
    setCamera(true);
    setMessage("Łączenie z kamerą…");
    void client.start();
  }

  async function toggleVR(e: React.MouseEvent<HTMLButtonElement>) {
    if (session.current) {
      await session.current.end();
      return;
    }
    if (pending) return;
    const trace = entry.current ?? traceEntry();
    entry.current = null;
    trace("click", e.isTrusted);
    setPending(true);
    setDiagnosis("Czekam na odpowiedź WebXR…");
    let granted = false;
    const waiting = window.setTimeout(() => {
      trace("waiting");
      setDiagnosis("WebXR nadal czeka. Sprawdź komunikat w goglach.");
    }, 8000);
    try {
      trace("request");
      if (!navigator.xr)
        throw new DOMException("Brak WebXR", "NotSupportedError");
      const current = await navigator.xr.requestSession("immersive-vr");
      granted = true;
      clearTimeout(waiting);
      trace("granted");
      current.addEventListener("end", () => trace("ended"), { once: true });
      setDiagnosis("");
      if (!video.current) {
        await current.end();
        return;
      }
      resumeVideo(video.current);
      session.current = current;
      setReport("");
      setVR(true);
      trace("import");
      const { enter } = await import("./scene");
      if (!video.current) {
        await current.end();
        return;
      }
      await enter(
        current,
        video.current,
        () => live.current,
        (summary) => {
          setReport(summary);
          session.current = null;
          setVR(false);
        },
        trace,
      );
    } catch (error) {
      trace(granted ? "failed" : "rejected", false, error);
      const detail =
        error instanceof Error || error instanceof DOMException
          ? error.name + " · " + error.message.slice(0, 180)
          : "Nieznany błąd";
      setDiagnosis(
        (granted ? "Inicjalizacja sceny" : "Żądanie WebXR") + " · " + detail,
      );
      await session.current?.end().catch(() => {});
      session.current = null;
      setVR(false);
    } finally {
      clearTimeout(waiting);
      setPending(false);
    }
  }

  const button = {
    border: "1px solid #477186",
    borderRadius: 12,
    padding: "14px 22px",
    background: "#122a3c",
    color: "#e5f6ff",
    font: "bold 17px system-ui",
    cursor: "pointer",
  };
  return (
    <section
      style={{
        background: "#040b14",
        color: "#ebf7ff",
        fontFamily: "system-ui",
        textAlign: "center",
        padding: "18px 12px",
        minHeight: "90vh",
      }}
    >
      <div
        style={{
          fontWeight: 700,
          fontSize: 20,
          color: vr ? "#61f1cf" : "#ffca76",
          marginBottom: 12,
        }}
      >
        {vr
          ? "VR • Sterowanie w symulatorze"
          : "Okno przeglądarki • Drążki przewijają stronę"}
      </div>
      <div
        style={{
          display: "flex",
          gap: 14,
          justifyContent: "center",
          flexWrap: "wrap",
        }}
      >
        <button style={button} onClick={toggleCamera}>
          {camera ? "Zamknij podgląd" : "Włącz kamerę Loony"}
        </button>
        <button
          style={{
            ...button,
            order: -1,
            fontSize: 22,
            minWidth: 260,
            background: available ? "#61f1cf" : "#253748",
            color: available ? "#061c21" : "#aabbcb",
          }}
          disabled={!available || pending}
          onPointerDown={(e) => {
            if (!vr) {
              entry.current = traceEntry();
              entry.current("pointer", e.isTrusted);
            }
          }}
          onPointerCancel={(e) => {
            entry.current?.("cancel", e.isTrusted);
            entry.current = null;
          }}
          data-xr-enter=""
          onClick={toggleVR}
        >
          {vr ? "Wyjdź z VR" : "Wejdź do VR"}
        </button>
      </div>
      {diagnosis && (
        <p role="alert" style={{ color: "#ffca76" }}>
          {diagnosis}
        </p>
      )}
      {report && (
        <p style={{ color: "#61f1cf" }}>Ostatnia sesja VR · {report}</p>
      )}
      <p
        role="status"
        style={{
          margin: "12px 0",
          fontSize: 15,
          color: message ? "#ffd291" : "#aac4d7",
        }}
      >
        {message ||
          (available && !vr
            ? "Wskaż „Wejdź do VR” i naciśnij przedni spust palcem wskazującym."
            : support)}
      </p>
      <div
        style={{
          position: "relative",
          margin: "auto",
          maxWidth: "min(1180px, max(320px, calc((100dvh - 245px) * 1.54)))",
        }}
      >
        <video
          ref={video}
          onLoadedMetadata={(event) => resumeVideo(event.currentTarget)}
          muted
          autoPlay
          playsInline
          style={{
            position: "absolute",
            left: (100 * screen.x) / width + "%",
            top: (100 * screen.y) / height + "%",
            width: (100 * screen.w) / width + "%",
            height: (100 * screen.h) / height + "%",
            objectFit: "contain",
          }}
        />
        <canvas
          ref={canvas}
          width={width}
          height={height}
          style={{ display: "block", width: "100%", position: "relative" }}
          aria-label="Kamera Loony i symulator. Kontrolery nie poruszają robotem."
        />
      </div>
      <p style={{ margin: "14px auto", fontSize: 16 }}>
        W VR podnieś kontrolery, aby zobaczyć podpowiedzi. Lewy drążek porusza
        tylko znacznikiem. Puść go, aby stanąć.
      </p>
    </section>
  );
}
