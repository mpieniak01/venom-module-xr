"use client";

import { exchange } from "./exchange";
import type { Exchange } from "./watchdog";
import { Diagnostics, type ReadAction } from "./diagnostics";
import { createPortal } from "react-dom";
import { useEffect, useRef, useState } from "react";
import { LoonaMediaSession } from "@/optional-modules/venom-module-loona/lib/loona-webrtc";
import { traceEntry } from "./entry";
import { lastReport } from "./telemetry";
import { TouchView, type TouchDisplay } from "./touch-view";
import type { Preview } from "./profile-preview";
import { Simulator, profiles, robots, type Robot } from "./controls";
import { driveLabels } from "./physical";
import { drawHUD, width, height, screen } from "./hud";

function resumeVideo(element: HTMLVideoElement | null) {
  if (element?.srcObject && element.paused) {
    void element.play().catch(() => {});
  }
}

// A Server Action here would serialize disk writes with the watchdog.
async function postTelemetry(item: object) {
  const response = await fetch("/xr/telemetry", {
    method: "POST",
    mode: "same-origin",
    redirect: "error",
    keepalive: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(item),
  });
  if (response.status !== 204) throw new Error("Błąd zapisu telemetrii XR");
}

type PanelProps = Readonly<{
  superviseAction?: Exchange;
  readAction?: ReadAction;
  saveAction?: (item: object) => Promise<void>;
}>;

export default function XRPanel({
  saveAction = postTelemetry,
  readAction,
  superviseAction = exchange,
}: PanelProps) {
  const [monitorOnly, setMonitorOnly] = useState(false);
  const [trainingOnly, setTrainingOnly] = useState(false);
  const [robot, setRobot] = useState<Robot>("sim");
  const [sample, setSample] = useState<Preview>();
  const [guided, setGuided] = useState(false);
  const [exercise, setExercise] = useState(false);
  const [gateStatus, setGateStatus] = useState("");
  const [stats, setStats] = useState("");
  const [offline, setOffline] = useState(false);
  const [physical, setPhysical] = useState(false);
  const [words, setWords] = useState(() => driveLabels("pl"));
  useEffect(() => setWords(driveLabels(document.documentElement.lang)), []);
  const padProfile = offline ? robot : exercise || physical ? "loona" : undefined;
  const pads = useRef<TouchDisplay>(null);
  const emulator = useRef<(() => void) | null>(null);
  const endurance = useRef(false);
  const followWithTouch = useRef(false);
  const counter = useRef<HTMLOutputElement>(null);
  const [bench, setBench] = useState(false);
  const benchButton = useRef<HTMLButtonElement>(null);
  const [nativeTest, setNativeTest] = useState(false);
  const remaining = useRef(0);
  const autoButton = useRef<HTMLButtonElement>(null);
  const [checked, setChecked] = useState(false);
  function releaseEmulator() {
    emulator.current?.();
    emulator.current = null;
  }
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
  const [cameraState, setCameraState] = useState<"waiting" | "preview" | "ready">("waiting");
  const connected = cameraState === "ready";
  const [message, setMessage] = useState("");
  const [available, setAvailable] = useState(false);
  const [support, setSupport] = useState("Sprawdzam WebXR…");

  useEffect(() => {
    if (new URLSearchParams(location.search).get("monitor") === "1") {
      setMonitorOnly(true);
      return;
    }
    const training =
      new URLSearchParams(location.search).get("training") === "1";
    setTrainingOnly(training);
    if (training) {
      setExercise(true);
      const usb = location.hash === "#bench" && location.hostname === "127.0.0.1";
      setBench(usb);
      if (usb || location.hash === "#touch") {
        setNativeTest(true);
        setGuided(true);
      }
    }
    setReport(lastReport());
    let active = true;
    const probe = async (mode: XRSessionMode) =>
      !!(await navigator.xr?.isSessionSupported(mode).catch(() => false));
    void Promise.all([probe("immersive-vr"), probe("immersive-ar")]).then(
      ([v, a]) => {
        if (!active) return;
        setAvailable(v);
        setChecked(true);
        traceEntry(saveAction)(v ? "ready" : "unsupported");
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
    drawHUD(ctx, new Simulator(), {}, false, false, 0, 0, training);
    const cleanup = () => {
      void session.current?.end().catch(() => {});
      releaseEmulator();
      media.current?.close();
    };
    const otherClick = (event: MouseEvent) => {
      if (
        session.current ||
        !(event.target instanceof Element) ||
        !canvas.current?.closest("section")?.contains(event.target)
      )
        return;
      if (event.target.closest("[data-xr-enter], [data-xr-exercise]")) return;
      traceEntry(saveAction)(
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
  }, [saveAction]);

  useEffect(() => {
    if (vr || camera || !canvas.current) return;
    const sim = new Simulator();
    if (exercise) sim.robot = robot;
    drawHUD(
      canvas.current.getContext("2d")!,
      sim,
      {},
      false,
      false,
      0,
      0,
      exercise,
    );
  }, [robot, exercise, camera, vr]);

  useEffect(() => {
    if (!bench || !checked || !available || pending || vr) return;
    const start = (e: KeyboardEvent) => {
      if (e.isTrusted && !e.repeat && e.key === "F8" && document.hasFocus())
        benchButton.current?.click();
    };
    window.addEventListener("keydown", start);
    const ready = () => {
      if (document.hasFocus() && document.visibilityState === "visible")
        traceEntry(item => saveAction({ ...item, emulated: true }))("ready");
    };
    ready();
    window.addEventListener("focus", ready);
    return () => {
      window.removeEventListener("keydown", start);
      window.removeEventListener("focus", ready);
    };
  }, [bench, checked, available, pending, vr, saveAction]);

  // Older camera clients provide a preview without a pilot session ID.
  function cameraPeer(client: LoonaMediaSession | null) {
    return (client as (LoonaMediaSession & { connectedPeerId?: string | null }) | null)?.connectedPeerId;
  }

  function toggleCamera() {
    if (trainingOnly || (exercise && !media.current)) return;
    setDiagnosis("");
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
        setCameraState(!live.current ? "waiting" : cameraPeer(client) ? "ready" : "preview");
        if (state.phase === "closed") {
          media.current = null;
          setCamera(false);
          const issue: string | undefined = state.issue;
          if (issue === "stopping") {
            setMessage("Jazda zablokowana. Loona nie potwierdziła zamknięcia poprzedniego podglądu. Spróbuj ponownie za chwilę.");
          } else if (issue === "inUse") {
            setMessage("Zamknij podgląd w drugiej karcie i spróbuj ponownie.");
          } else {
            setMessage(issue ? "Brak obrazu. Sprawdź rezerwację pilota i połączenie WebRTC." : "");
          }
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

  async function toggleVR(
    e: React.MouseEvent<HTMLButtonElement>,
    emulate = false,
    automatic = false,
    drive = false,
  ) {
    if (!automatic || e.isTrusted) remaining.current = 0;
    if (session.current) {
      await session.current.end();
      return;
    }
    if (pending || (automatic && (!emulate || media.current || camera))) return;
    const peer = cameraPeer(media.current);
    if (drive && (!peer || !e.isTrusted || !live.current || !camera || automatic || guided ||
      exercise || trainingOnly || bench || nativeTest)) {
      setPhysical(false);
      setMessage(!peer || !live.current ? words.wait : words.hint);
      return;
    }
    const drill =
      automatic || exercise || media.current
        ? {
            robot,
            guided: automatic || guided,
            bench: bench && trainingOnly && !emulate && robot === "sim",
            endurance: automatic && !e.isTrusted && endurance.current,
            countdown(seconds: number) {
              if (counter.current && counter.current.value !== String(seconds))
                counter.current.value = String(seconds);
            },
            advance: undefined as ((passed: number) => void) | undefined,
            select: setRobot,
            detail: setSample,
            faults: new Set<string>(),
            offline: !media.current,
            physical: drive && peer ? peer : undefined,
            shadow: emulate && exercise && !!media.current,
            report: (status: string, fault?: string) => {
              setGateStatus(status);
              if (fault) setDiagnosis(fault);
            },
            stats: setStats,
            exchange: superviseAction,
          }
        : undefined;
    setMessage("");
    setOffline(!!drill?.offline);
    setGateStatus("");
    setStats("");
    setSample(undefined);
    const save = emulate || bench
      ? (item: object) => saveAction({ ...item, emulated: true })
      : saveAction;
    const trace = emulate || bench
      ? traceEntry(save)
      : (entry.current ?? traceEntry(save));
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
      if (emulate) {
        const { installQuest } = await import("./emulator");
        if (!canvas.current) return;
        const installed = installQuest(drill?.faults, automatic, drive);
        emulator.current = installed.close;
        if (automatic && drill?.offline) drill.advance = installed.advance;
      }
      if (!navigator.xr)
        throw new DOMException("Brak WebXR", "NotSupportedError");
      const current = await navigator.xr.requestSession("immersive-vr");
      granted = true;
      clearTimeout(waiting);
      trace("granted");
      current.addEventListener(
        "end",
        () => {
          trace("ended");
          queueMicrotask(releaseEmulator);
        },
        { once: true },
      );
      setDiagnosis("");
      if (!video.current) {
        await current.end();
        return;
      }
      resumeVideo(video.current);
      setPhysical(drive);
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
        (summary, completed) => {
          if (automatic && !completed) remaining.current = 0;
          if (automatic && drill?.endurance && followWithTouch.current) {
            followWithTouch.current = false;
            setRobot("sim");
            setGuided(true);
            setNativeTest(true);
            history.replaceState(
              history.state,
              "",
              location.pathname + location.search + "#touch",
            );
          }
          setPhysical(false);
          setReport(summary);
          session.current = null;
          setVR(false);
        },
        trace,
        save,
        emulate,
        emulate ? (input) => pads.current?.show(input) : undefined,
        drill,
      );
    } catch (error) {
      setPhysical(false);
      remaining.current = 0;
      trace(granted ? "failed" : "rejected", false, error);
      const detail =
        error instanceof Error || error instanceof DOMException
          ? error.name + " · " + error.message.slice(0, 180)
          : "Nieznany błąd";
      setDiagnosis(
        (granted ? "Inicjalizacja sceny" : "Żądanie WebXR") + " · " + detail,
      );
      await session.current?.end().catch(() => {});
      releaseEmulator();
      session.current = null;
      setVR(false);
    } finally {
      clearTimeout(waiting);
      setPending(false);
    }
  }

  useEffect(() => {
    const cancel = (event: KeyboardEvent) => {
      if (event.key === "Escape") remaining.current = 0;
    };
    window.addEventListener("keydown", cancel, true);
    return () => window.removeEventListener("keydown", cancel, true);
  }, []);
  // ADB can open a loopback training URL without access to browser debugging.
  // Consume the fragment once. A reload must never start another batch.
  useEffect(() => {
    if (
      !trainingOnly ||
      !checked ||
      !["127.0.0.1", "localhost"].includes(location.hostname)
    )
      return;
    const batch = /^#autotest=([1-6]|long|long-touch)$/.exec(location.hash);
    if (batch) {
      followWithTouch.current = batch[1] === "long-touch";
      endurance.current = batch[1].startsWith("long");
      remaining.current = endurance.current ? 1 : Number(batch[1]);
      history.replaceState(
        history.state,
        "",
        location.pathname + location.search,
      );
    }
    if (vr || pending || camera || monitorOnly || !remaining.current) return;
    const timer = window.setTimeout(() => {
      if (
        media.current ||
        session.current ||
        !autoButton.current ||
        autoButton.current.disabled
      )
        return;
      remaining.current--;
      autoButton.current.click();
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [trainingOnly, checked, vr, pending, camera, monitorOnly]);

  const button = {
    border: "1px solid #477186",
    borderRadius: 12,
    padding: "14px 22px",
    background: "#122a3c",
    color: "#e5f6ff",
    font: "bold 17px system-ui",
    cursor: "pointer",
  };
  if (monitorOnly && readAction)
    return <Diagnostics read={readAction} monitor />;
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
        {physical ? words.title : bench ? "Quest USB · natywny WebXR · symulowane Touch" : nativeTest
          ? "Quest · fizyczne kontrolery Touch na wirtualnym torze"
          : vr && followWithTouch.current
            ? "Trwa automatyczna próba 120 s · zostaw gogle na głowie"
            : vr
              ? "VR • Sterowanie w symulatorze"
              : camera
                ? "Venom XR · Kamera Loony"
                : exercise
                ? "Venom XR · Tor treningowy offline"
                : "Venom XR · Symulator Loony"}
      </div>
      {exercise && !camera && !vr && !nativeTest && (
        <div
          data-xr-exercise=""
          role="group"
          aria-label="Profile treningowe"
          style={{
            margin: "0 auto 16px",
            maxWidth: 880,
            display: "flex",
            gap: 10,
            flexWrap: "wrap",
          }}
        >
          {robots.map((id) => {
            const profile = profiles[id],
              selected = id === robot;
            return (
              <button
                key={id}
                disabled={pending}
                aria-pressed={selected}
                aria-label={profile.name}
                onClick={() => setRobot(id)}
                style={{
                  ...button,
                  flex: "1 1 200px",
                  textAlign: "left",
                  background: selected ? "#103732" : "#0a1c2c",
                  borderColor: selected ? "#61f1cf" : "#385168",
                  padding: "12px 16px",
                }}
              >
                <span style={{ color: selected ? "#61f1cf" : "#e5f6ff" }}>
                  {selected ? "●  " : "○  "}
                  {profile.name}
                </span>
                <span
                  style={{
                    display: "block",
                    font: "14px/1.5 system-ui",
                    color: "#c4d7ea",
                    marginTop: 6,
                  }}
                >
                  {profile.drive} · {profile.turn}
                  <br />
                  {profile.head} · {profile.gas}
                </span>
              </button>
            );
          })}
        </div>
      )}
      <div
        style={{
          display: "flex",
          gap: 14,
          justifyContent: "center",
          flexWrap: "wrap",
        }}
      >
        {checked && !nativeTest && !vr && !camera && (
          <button
            data-xr-enter=""
            ref={autoButton}
            style={{ ...button, borderColor: "#61f1cf" }}
            disabled={pending}
            onClick={(event) => toggleVR(event, true, true)}
          >
            Autotest offline
          </button>
        )}
        {checked && !vr && camera && !exercise && !guided && !trainingOnly && !nativeTest && !bench && (
          <button
            type="button"
            data-xr-enter=""
            data-xr-physical=""
            style={{
              ...button, order: -3, fontSize: 21,
              background: connected ? "#ffca76" : "#253748",
              color: connected ? "#141f2b" : "#aabbcb",
            }}
            disabled={pending || !connected}
            onClick={(event) => toggleVR(event, !available, false, true)}
          >
            {connected ? (available ? words.vr : words.pc) : cameraState === "preview" ? words.noPeer : words.wait}
          </button>
        )}
        {checked && !physical && !vr && (exercise || camera) && (
          <label data-xr-exercise="" style={{ alignSelf: "center" }}>
            <input
              type="checkbox"
              checked={guided}
              disabled={pending || nativeTest}
              onChange={(event) => setGuided(event.target.checked)}
            />{" "}
            Test Touch na HUD
          </label>
        )}
        {checked && !nativeTest && !available && !vr && (
          <button
            data-xr-enter=""
            style={{
              ...button,
              background: "#61f1cf",
              color: "#061c21",
              order: -2,
            }}
            disabled={pending}
            onClick={(event) => toggleVR(event, true)}
          >
            {camera && <span>Symulacja · </span>}
            <span>Uruchom emulator Quest 3</span>
          </button>
        )}
        {checked && !physical && !trainingOnly && (!available || !camera) && !vr && (
          <label
            data-xr-exercise=""
            style={{ alignSelf: "center", cursor: "pointer" }}
          >
            <input
              type="checkbox"
              checked={exercise}
              disabled={pending}
              onChange={(event) => setExercise(event.target.checked)}
            />{" "}
            {available ? "Tor treningowy" : "Test zabezpieczeń"} ·{" "}
            {camera ? "kamera Loony · API demo" : "offline"}
          </label>
        )}
        {vr &&
          emulator.current &&
          createPortal(
            <>
              {" "}
              {followWithTouch.current ? (
                <div
                  style={{
                    position: "fixed",
                    zIndex: 10001,
                    inset: 0,
                    display: "grid",
                    placeItems: "center",
                    background: "#071625ed",
                    color: "#eef7ff",
                  }}
                >
                  <section
                    style={{
                      textAlign: "center",
                      padding: "clamp(16px,4vh,44px)",
                      border: "1px solid #33536b",
                      borderRadius: 24,
                      background: "#0b1421",
                      maxWidth: "90vw",
                    }}
                  >
                    <strong style={{ fontSize: "clamp(18px,4vh,32px)" }}>
                      Quest · automatyczny test USB
                    </strong>
                    <div
                      style={{
                        fontSize: "clamp(42px,12vh,96px)",
                        color: "#61f1cf",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      <output ref={counter}>120</output> s
                    </div>
                    <div style={{ fontSize: "clamp(16px,3vh,26px)" }}>
                      Zostaw gogle na głowie. Nic nie klikaj.
                    </div>
                    <p>Po teście pojawi się „Wejdź do VR”.</p>
                    <button
                      style={button}
                      onClick={() => void session.current?.end()}
                    >
                      Zakończ wcześniej
                    </button>
                  </section>
                </div>
              ) : (
                <>
                  <TouchView ref={pads} robot={padProfile} selectable={offline} />
                  <div
                    style={{
                      position: "fixed",
                      zIndex: 10000,
                      inset: "auto 0 0",
                      display: "flex",
                      gap: "6px 16px",
                      alignItems: "center",
                      justifyContent: "center",
                      flexWrap: "wrap",
                      padding: 8,
                      background: "#04121eee",
                      color: "#eefaff",
                      font: "clamp(11px,1.8vh,14px)/1.3 system-ui",
                    }}
                  >
                    {offline ? (
                      <div
                        data-xr-profile={robot}
                        style={{
                          textAlign: "center",
                          flexBasis: "100%",
                          fontWeight: 600,
                          color: "#61f1cf",
                        }}
                      >
                        {profiles[robot].name} · C otwórz na postoju · A/D
                        wybierz · C zatwierdź
                      </div>
                    ) : (
                      <strong style={{ color: "#61f1cf" }}>
                        {physical ? words.title : "Quest 3 · bez jazdy"}
                      </strong>
                    )}
                    {sample && (
                      <div
                        data-xr-preview=""
                        style={{ color: sample.ok ? "#e5f6ff" : "#ffca76" }}
                      >
                        API demo · {sample.request} → {sample.response}
                      </div>
                    )}
                    {(exercise || gateStatus) && (
                      <div style={{ flexBasis: "100%", textAlign: "center" }}>
                        <strong style={{ color: "#ffca76" }}>
                          {offline
                            ? "Tor WebRTC offline · nadzór serwera"
                            : "Kamera Loony"}{" "}
                          · <output data-xr-gate="">{gateStatus}</output>
                          {offline && <span data-xr-stats=""> · {stats}</span>}
                        </strong>
                        <div>
                          U gaz · Q hamulec · B stop · {physical ? "M wycentruj · Esc wyjdź" : "Przytrzymaj 1 zamrożenie obrazu / 2 brak prawego Touch / 3 utrata łącza"}
                        </div>
                      </div>
                    )}
                    {padProfile && padProfile !== "sim" ? (
                      <span>
                        {physical
                          ? "W/S jazda · A/D łuk · ←/→ obrót · ↑/↓ kamera także w ruchu"
                          : "W/S jazda · " + profiles[padProfile].turn + " ←/→ · " + profiles[padProfile].head}
                      </span>
                    ) : (
                      <>
                        <span>W/S jazda · A/D skręt</span>
                        <span>↕ głowa · ↔ obrót · M wycentruj</span>
                      </>
                    )}
                    <span>Shift · połowa wychylenia</span>
                    {readAction && <Diagnostics read={readAction} overlay />}
                    <button
                      style={{ ...button, padding: "6px 12px" }}
                      onClick={() => void session.current?.end()}
                    >
                      Wyjdź · Esc
                    </button>
                  </div>
                </>
              )}
            </>,
            document.body,
          )}
        {!trainingOnly && (
          <button
            style={button}
            disabled={pending || ((exercise || vr) && !camera)}
            onClick={toggleCamera}
          >
            {camera ? "Zamknij podgląd" : "Włącz kamerę Loony"}
          </button>
        )}
        <button
          style={{
            ...button,
            order: -1,
            fontSize: 22,
            minWidth: 260,
            background: available ? "#61f1cf" : "#253748",
            color: available ? "#061c21" : "#aabbcb",
          }}
          hidden={camera && !available && !vr}
          ref={benchButton}
          disabled={!available || pending}
          onPointerDown={(e) => {
            if (!vr) {
              entry.current = traceEntry(saveAction);
              entry.current("pointer", e.isTrusted);
            }
          }}
          onPointerCancel={(e) => {
            entry.current?.("cancel", e.isTrusted);
            entry.current = null;
          }}
          data-xr-enter=""
          onClick={(event) => toggleVR(event)}
        >
          {camera && !vr && available && <span>Symulacja · </span>}
          <span>{vr ? "Wyjdź z VR" : bench ? "WebXR · symulowane Touch (F8)" : "Wejdź do VR"}</span>
        </button>
      </div>
      {diagnosis && !(physical && vr) && (
        <p role="alert" style={{ color: "#ffca76" }}>
          {diagnosis}
        </p>
      )}
      {report && (
        <p style={{ color: "#61f1cf" }}>Ostatnia sesja VR · {report}</p>
      )}
      {!vr && readAction && <Diagnostics read={readAction} />}
      <p
        role="status"
        style={{
          margin: "12px 0",
          fontSize: 15,
          color: message ? "#ffd291" : "#aac4d7",
        }}
      >
        {physical && vr ? gateStatus || words.waitPilot : message ||
          (camera && !vr && !exercise && !guided ? words.hint : "") ||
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
          aria-label={
            physical ? words.title : camera && !vr ? "Kamera Loony" : exercise && !camera
              ? "Symulator offline · " + profiles[robot].name
              : "Kamera Loony i symulator. Kontrolery nie poruszają robotem."
          }
        />
      </div>
      <p style={{ margin: "14px auto", fontSize: 16 }}>
        {physical || (camera && !vr && !exercise && !guided) ? words.map : bench ? "Próba USB na torze treningowym. Wejście obu kontrolerów jest generowane automatycznie." : nativeTest
          ? "X/Y trzymaj w lewej dłoni, A/B w prawej. Wybierz „Wejdź do VR”. Po sygnale gotowości trzymaj prawy spust wskazującym palcem. Kciukami wychyl lewy drążek do przodu, prawy w bok. Lewy spust wciśnij dopiero na polecenie hamowania."
          : exercise && !camera
            ? "Na postoju kliknij lewy drążek (C), wybierz profil w bok i kliknij ponownie. Lewy spust hamuje, prawy dodaje gazu. B stop · X wyjście."
            : available
              ? "W VR podnieś kontrolery, aby zobaczyć podpowiedzi. W oknie przeglądarki drążki przewijają stronę."
              : "Na PC włącz kamerę, a potem uruchom emulator Quest 3."}{" "}
        {!physical && (vr || !camera || exercise || guided) && "Sterowanie działa tylko w symulacji."}
      </p>
    </section>
  );
}
