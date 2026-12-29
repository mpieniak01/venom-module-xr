"use client";

import type { RiderPanel } from "./rider-view";
import { VisionMode } from "@/lib/optional-modules/vision-mode";
import { exchange } from "./exchange";
import type { Exchange } from "./watchdog";
import { Diagnostics, type ReadAction } from "./diagnostics";
import { createPortal } from "react-dom";
import { useEffect, useRef, useState } from "react";
import { loonaRequest, type LoonaReservation } from "@/optional-modules/venom-module-loona/lib/loona-api";
import { LoonaMediaSession } from "@/optional-modules/venom-module-loona/lib/loona-webrtc";
import { traceEntry } from "./entry";
import { isQuestBrowser } from "./quest-browser.mjs";
import { lastReport } from "./telemetry";
import { TouchView, type TouchDisplay } from "./touch-view";
import type { Preview } from "./profile-preview";
import { Simulator, profiles, robots, type Robot } from "./controls";
import { driveLabels } from "./physical";
import { launcherLabels } from "./quest-launcher";
import { drawHUD, width, height, screen } from "./hud";
import { SpatialCapturePanel } from "./spatial-capture-panel";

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

export default function XRPanel(props: PanelProps) {
  const [spatialCapture, setSpatialCapture] = useState(false);
  useEffect(() => {
    if (/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(new URLSearchParams(location.search).get("session") ?? "")) setSpatialCapture(true);
  }, []);
  if (spatialCapture) {
    const capture = <SpatialCapturePanel onBack={() => setSpatialCapture(false)} />;
    return new URLSearchParams(location.search).get("quest") === "1"
      ? createPortal(<div style={{ position: "fixed", inset: 0, zIndex: 10000, overflow: "auto" }}>{capture}</div>, document.body)
      : capture;
  }
  return <RobotXRPanel {...props} onSpatialCapture={() => setSpatialCapture(true)} />;
}

function RobotXRPanel({
  saveAction = postTelemetry,
  readAction,
  superviseAction = exchange,
  onSpatialCapture,
}: PanelProps & { onSpatialCapture: () => void }) {
  const [vision, setVision] = useState(false);
  const [launcher, setLauncher] = useState(false);
  const [disconnected, setDisconnected] = useState(false);
  const [labels, setLabels] = useState(() => launcherLabels("pl"));
  const [monitorOnly, setMonitorOnly] = useState(false);
  const [riderOnly, setRiderOnly] = useState(false);
  const [directSight, setDirectSight] = useState(false);
  const [simulation, setSimulation] = useState(false);
  const [usbPanel, setUsbPanel] = useState(false);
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
  const [riderDemo, setRiderDemo] = useState(false);
  const [riderLive, setRiderLive] = useState(false);
  const [riderPanel, setRiderPanel] = useState<RiderPanel>();
  const padProfile = riderDemo || riderLive ? "rider" : offline ? robot : exercise || physical ? "loona" : undefined;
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
  const openingPilot = useRef<AbortController | null>(null);
  const [pending, setPending] = useState(false);
  const [diagnosis, setDiagnosis] = useState("");
  const [vr, setVR] = useState(false);
  const [camera, setCamera] = useState(false);
  const [cameraState, setCameraState] = useState<"waiting" | "preview" | "ready">("waiting");
  const connected = cameraState === "ready";
  const [message, setMessage] = useState("");
  const [available, setAvailable] = useState(false);
  const [quest, setQuest] = useState(false);
  const retryVR = useRef<() => void>(() => {});
  const requesting = useRef(false);
  const [support, setSupport] = useState("Sprawdzam WebXR…");

  useEffect(() => {
    if (new URLSearchParams(location.search).get("monitor") === "1") {
      setMonitorOnly(true);
      return;
    }
    const training =
      new URLSearchParams(location.search).get("training") === "1";
    const dedicated = !training && new URLSearchParams(location.search).get("rider") === "live";
    setRiderOnly(dedicated);
    setSimulation(training);
    const selectInput = () => {
      if (!session.current && !requesting.current)
        setUsbPanel(dedicated && location.origin === "http://127.0.0.1:3300" && location.hash === "#usb-keys");
    };
    selectInput();
    window.addEventListener("hashchange", selectInput);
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
    setReport(lastReport(dedicated));
    const fromLibrary = !training && !dedicated && new URLSearchParams(location.search).get("quest") === "1";
    setLauncher(fromLibrary);
    const headset = fromLibrary || isQuestBrowser(navigator.userAgent);
    const connectivity = () => setDisconnected(!navigator.onLine);
    setLabels(launcherLabels(document.documentElement.lang));
    if (fromLibrary) {
      connectivity();
      window.addEventListener("online", connectivity);
      window.addEventListener("offline", connectivity);
    }
    setQuest(headset);
    // Browser focus can return after wake without reloading the document.
    // Probe support only, never enter a session outside the user's click.
    let revision = 0;
    let timer: number | undefined;
    const detect = () => {
      if (session.current || requesting.current || emulator.current) return;
      const attempt = ++revision;
      window.clearTimeout(timer);
      const finish = (supported: boolean) => {
        if (attempt !== revision) return;
        ++revision;
        window.clearTimeout(timer);
        if (session.current || requesting.current || emulator.current) return;
        setAvailable(supported);
        setChecked(true);
        traceEntry(saveAction, dedicated)(supported ? "ready" : "unsupported");
        setSupport(!window.isSecureContext ? "WebXR wymaga HTTPS lub localhost"
          : supported ? "WebXR dostępne" : "WebXR niedostępne w tym oknie");
      };
      timer = window.setTimeout(() => finish(false), 3500);
      if (!navigator.xr?.isSessionSupported) return finish(false);
      try {
        void navigator.xr.isSessionSupported("immersive-vr").then(finish, () => finish(false));
      } catch {
        finish(false);
      }
    };
    retryVR.current = detect;
    detect();
    const refresh = () => {
      if (!document.hidden && (headset || dedicated)) detect();
    };
    const ctx = canvas.current!.getContext("2d")!;
    drawHUD(ctx, new Simulator(), {}, false, false, 0, 0, training);
    const cleanup = () => {
      void session.current?.end().catch(() => {});
      releaseEmulator();
      openingPilot.current?.abort();
      media.current?.close();
    };
    const otherClick = (event: MouseEvent) => {
      if (
        session.current ||
        !(event.target instanceof Element) ||
        !canvas.current?.closest("section")?.contains(event.target)
      )
        return;
      if (event.target.closest("[data-xr-enter], [data-xr-exercise], [data-xr-mode], [data-xr-retry]")) return;
      traceEntry(saveAction, dedicated)(
        event.target.closest("button") ? "camera" : "outside",
        event.isTrusted,
      );
    };
    document.addEventListener("click", otherClick, true);
    // Quest Browser can resume with hasFocus() changed and no focus event.
    // Track transitions on Quest and on the dedicated Rider screen.
    let previousFocus = document.hasFocus();
    const focusChanged = () => {
      const current = document.hasFocus();
      if (current === previousFocus) return;
      previousFocus = current;
      if (current) refresh();
      if (dedicated && !session.current && !entry.current && !document.hidden)
        traceEntry(saveAction, true)("rider-visible");
    };
    const focusTimer = headset || dedicated ? window.setInterval(focusChanged, 1000) : undefined;
    const resume = () => {
      if (!document.hidden) resumeVideo(video.current);
      refresh();
      previousFocus = document.hasFocus();
      if (dedicated && !session.current && !entry.current)
        traceEntry(saveAction, true)(document.hidden ? "rider-hidden" : "rider-visible");
    };
    const onFocus = () => {
      if (previousFocus === document.hasFocus()) refresh();
      focusChanged();
    };
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", focusChanged);
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("pageshow", refresh);
    window.addEventListener("pagehide", cleanup);
    return () => {
      ++revision;
      window.clearTimeout(timer);
      window.removeEventListener("online", connectivity);
      window.removeEventListener("offline", connectivity);
      window.removeEventListener("pageshow", refresh);
      window.removeEventListener("hashchange", selectInput);
      document.removeEventListener("click", otherClick, true);
      window.clearInterval(focusTimer);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", focusChanged);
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

  async function toggleCamera(event: React.MouseEvent<HTMLButtonElement>) {
    if (!event.isTrusted || openingPilot.current) return;
    if (trainingOnly || (exercise && !media.current)) return;
    setDiagnosis("");
    if (media.current) {
      media.current.close();
      return;
    }
    if (simulation || pending || document.hidden) return;
    const opening = new AbortController();
    openingPilot.current = opening;
    setPending(true);
    setMessage(labels.pilot);
    const signal = AbortSignal.any([opening.signal, AbortSignal.timeout(24000)]);
    const readPilot = () => loonaRequest<LoonaReservation>("/reservation", { signal });
    try {
      let pilot = await readPilot();
      if (pilot.phase === "available" && !pilot.program_running && !pilot.displaying && !document.hidden) {
        // Only this explicit physical-panel action may open a free pilot.
        // Never replace an active pilot or retry a lost reservation.
        pilot = await loonaRequest<LoonaReservation>("/reservation", { method: "POST", signal });
      }
      while (pilot.phase === "reserving" && !document.hidden) {
        await new Promise(resolve => window.setTimeout(resolve, 400));
        signal.throwIfAborted();
        pilot = await readPilot();
      }
      signal.throwIfAborted();
      if (document.hidden || pilot.phase !== "reserved" || pilot.program_running || pilot.displaying) {
        setMessage(pilot.phase === "lost" || pilot.phase === "unavailable"
          ? labels.unavailable
          : labels.busy);
        return;
      }
    } catch {
      if (!opening.signal.aborted) setMessage(labels.unreachable);
      return;
    } finally {
      if (openingPilot.current === opening) {
        openingPilot.current = null;
        setPending(false);
      }
    }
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
            setMessage(labels.stopping);
          } else if (issue === "inUse") {
            setMessage(labels.inUse);
          } else {
            setMessage(issue ? labels.missing : "");
          }
        } else {
          setMessage(live.current ? "" : labels.video);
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
    setMessage(labels.camera);
    void client.start();
  }

  async function previewQuestCamera() {
    if (!quest || pending || requesting.current || session.current || media.current || document.hidden) return;
    if (!navigator.xr || typeof XRWebGLBinding === "undefined" ||
        !("getCameraImage" in XRWebGLBinding.prototype)) {
      setDiagnosis(labels.noCamera);
      return;
    }
    setDiagnosis("");
    requesting.current = true;
    setPending(true);
    try {
      // Separate explicit request. Robot sessions never ask for camera-access.
      const current = await navigator.xr.requestSession("immersive-ar", {
        requiredFeatures: ["camera-access"],
      });
      session.current = current;
      if (!canvas.current) return;
      const { viewQuestCamera } = await import("./quest-vision");
      await viewQuestCamera(current, labels.closeCamera);
    } catch {
      setDiagnosis(labels.noCamera);
    } finally {
      await session.current?.end().catch(() => {});
      session.current = null;
      requesting.current = false;
      setPending(false);
    }
  }

  async function exitVR() {
    try {
      await session.current?.end();
    } catch (error) {
      // The headset can end WebXR while camera shutdown is still pending.
      if (!(error instanceof DOMException && error.name === "InvalidStateError"))
        setDiagnosis(labels.closing);
    }
  }

  async function toggleVR(
    e: React.MouseEvent<HTMLButtonElement>,
    emulate = false,
    automatic = false,
    drive = false,
    mode?: "demo" | "live",
  ) {
    if (!automatic || e.isTrusted) remaining.current = 0;
    if (session.current) {
      await exitVR();
      return;
    }
    if (!checked || pending || requesting.current ||
        (emulate ? quest : !available) ||
        (automatic && (!emulate || media.current || camera))) return;
    const demo = mode === "demo";
    const real = mode === "live";
    const physicalRequested = drive || real;
    if (!riderOnly && !trainingOnly && simulation === physicalRequested) return;
    if (riderOnly && (!real || emulate || !available)) return;
    if (real && (emulate === available || exercise)) return;
    if (mode && (!e.isTrusted || camera || media.current || automatic || drive ||
      guided || trainingOnly || bench || nativeTest)) return;
    const peer = cameraPeer(media.current);
    if (drive && (!peer || !e.isTrusted || !live.current || !camera || automatic || guided ||
      exercise || trainingOnly || bench || nativeTest)) {
      setPhysical(false);
      setMessage(!peer || !live.current ? words.wait : words.hint);
      return;
    }
    const drill =
      mode || automatic || exercise || media.current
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
            riderDemo: demo,
            vision: vision && physicalRequested && !automatic,
            directSight: directSight && emulate && !available && physicalRequested &&
              e.isTrusted && !automatic && !simulation && !bench && !nativeTest,
            riderDirect: real && e.isTrusted && !automatic,
            usbKeys: usbPanel && riderOnly && real && !emulate && location.origin === "http://127.0.0.1:3300"
              && location.hash === "#usb-keys",
            riderLive: real ? setRiderPanel : undefined,
            offline: !mode && !media.current,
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
      : (entry.current ?? traceEntry(save, real));
    entry.current = null;
    trace("click", e.isTrusted);
    requesting.current = true;
    setPending(true);
    setDiagnosis(labels.waiting);
    let granted = false;
    const waiting = window.setTimeout(() => {
      trace("waiting");
      setDiagnosis(labels.delayed);
    }, 8000);
    try {
      trace("request");
      if (emulate) {
        const { installQuest } = await import("./emulator");
        if (!canvas.current) return;
        const installed = installQuest(real ? undefined : drill?.faults, automatic, drive || real);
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
      setRiderPanel(undefined);
      setRiderLive(real);
      setRiderDemo(demo);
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
          setDirectSight(false);
          setPhysical(false);
          setRiderDemo(false);
          setRiderLive(false);
          setReport(summary);
          session.current = null;
          if (riderOnly) setUsbPanel(location.origin === "http://127.0.0.1:3300" && location.hash === "#usb-keys");
          setVR(false);
        },
        trace,
        save,
        emulate,
        emulate ? (input) => pads.current?.show(input) : undefined,
        drill,
      );
    } catch (error) {
      setRiderLive(false);
      setRiderDemo(false);
      setPhysical(false);
      remaining.current = 0;
      trace(granted ? "failed" : "rejected", false, error);
      const detail =
        error instanceof Error || error instanceof DOMException
          ? error.name + " · " + error.message.slice(0, 180)
          : labels.unknown;
      setDiagnosis(
        (granted ? labels.init : labels.request) + " · " + detail,
      );
      await session.current?.end().catch(() => {});
      releaseEmulator();
      session.current = null;
      setVR(false);
    } finally {
      clearTimeout(waiting);
      requesting.current = false;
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
      quest ||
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
  }, [trainingOnly, quest, checked, vr, pending, camera, monitorOnly]);

  const button = {
    border: "1px solid #477186",
    borderRadius: 12,
    padding: "14px 22px",
    background: "#122a3c",
    color: "#e5f6ff",
    fontFamily: "system-ui", fontWeight: "bold", fontSize: 17,
    cursor: "pointer",
  };
  const needsVR = quest || riderOnly || nativeTest;
  const blocked = needsVR && !available;
  const ready = checked && !blocked && !pending && !disconnected;
  const chooser = !trainingOnly && !nativeTest && !vr;
  const idlePhysical = chooser && !simulation && !camera;
  function chooseSimulation(next: boolean) {
    if (pending || session.current || next === simulation) return;
    setDirectSight(false);
    setSimulation(next);
    setExercise(false);
    setGuided(false);
    setRobot("sim");
    if (!camera) setMessage("");
    setDiagnosis("");
    setReport("");
    setGateStatus("");
  }
  const panelButton = { ...button, minWidth: "min(285px, 100%)", borderColor: "#61f1cf" };
  const stage = vr ? (emulator.current ? "emulator" : "immersive")
    : !checked ? "checking" : blocked ? "unsupported" : available ? "window" : "pc";
  const input = bench ? "synthetic" : usbPanel ? "usb"
    : emulator.current || !(needsVR || available) ? "keyboard" : "touch";
  const driveMap = input === "keyboard" ? labels.keys : labels.map;
  const controls = !checked ? "Sprawdzam sterowanie…" : needsVR || available
    ? "VR · kontrolery Touch" : "PC · klawiatura";
  const connection = (
    <div data-xr-state={stage} data-xr-input={checked ? input : undefined}
      aria-live="polite" style={{
        maxWidth: 760, margin: "0 auto 12px", padding: "10px 14px",
        border: "1px solid #26465a", borderRadius: 12, background: "#0a1929",
      }}>
      <strong style={{ color: stage === "unsupported" ? "#ffca76" : "#61f1cf" }}>
        {stage === "checking" || stage === "unsupported" ? support
          : stage === "window" ? "Okno przeglądarki · VR wyłączone"
          : stage === "immersive" ? "VR aktywne"
          : stage === "emulator" ? "PC · emulator Questa"
          : "PC · klawiatura"}
      </strong>
      {checked && input !== "keyboard" && <span> · {input === "usb" ? "Klawiatura PC przez USB"
        : input === "synthetic" ? "Symulowane Touch" : "Quest · Touch"}</span>}
      {stage === "window" && input === "touch" && (
        <div style={{ marginTop: 6 }}>Wskaż przycisk i naciśnij przedni spust. Drążki sterują dopiero w VR.</div>
      )}
      {stage === "unsupported" && quest && (
        <div style={{ marginTop: 8 }}>
          <button type="button" data-xr-retry="" style={button}
            onClick={() => retryVR.current()}>Sprawdź WebXR ponownie</button>
        </div>
      )}
    </div>
  );
  const lastSession = report && (
    <details style={{ maxWidth: 760, margin: "16px auto", textAlign: "left",
      border: "1px solid #26465a", borderRadius: 12, padding: "10px 14px", background: "#0a1929" }}>
      <summary style={{ cursor: "pointer", color: "#c5daec" }}>
        {riderOnly ? "Poprzednia sesja Rider-Pi" : "Ostatnia sesja XR"}
      </summary>
      <p style={{ margin: "10px 0 0", fontSize: 15, lineHeight: 1.5, overflowWrap: "anywhere" }}>{report}</p>
    </details>
  );
  const card = {
    flex: "1 1 270px", maxWidth: 350, padding: 14, borderRadius: 16,
    background: "#0a1929", border: "1px solid #26465a",
  };
  const riderButton = (
    <button
      data-xr-enter=""
      data-rider-live=""
      style={riderOnly || available ? { ...button, borderColor: "#ffca76",
        background: "#ffca76", color: "#101922", fontSize: 22 } : panelButton}
      disabled={!ready}
      title={labels.riderDrive}
      onPointerDown={(event) => {
        if (!available) return;
        entry.current = traceEntry(saveAction, true);
        entry.current("pointer", event.isTrusted);
      }}
      onPointerCancel={(event) => {
        entry.current?.("cancel", event.isTrusted);
        entry.current = null;
      }}
      onClick={(event) => toggleVR(event, !available, false, false, "live")}
    >
      {available || needsVR ? labels.rider : "Rider-Pi · panel sterowania"}
    </button>
  );
  const visionSwitch = !vr && checked && !simulation && !usbPanel && (
    <>
    <label style={{ display: "block", margin: "15px auto", color: "#c5daec" }}>
      {labels.vision}{" "}
      <select style={{ ...button, fontSize: 16, padding: "7px 12px" }}
        data-xr-vision="" value={vision ? "on" : "off"} disabled={pending}
        onChange={event => setVision(event.target.value === "on")}>
        <option value="off">{labels.off}</option>
        <option value="on">{labels.on}</option>
      </select>
      {vision && <small style={{ display: "block", maxWidth: 640, margin: "8px auto", lineHeight: 1.4 }}>
        {labels.followHelp}
      </small>}
    </label>
    {!pending&&<div style={{maxWidth:480,margin:"8px auto",display:"grid",gap:6}}>
      <VisionMode source="rider" onChange={()=>setVision(true)}/>
      {!riderOnly&&<VisionMode source="loona" onChange={()=>setVision(true)}/>}
    </div>}
    </>
  );
  if (riderOnly) return (
    <section data-rider-quest="" style={{
      margin: "24px auto", maxWidth: 760, padding: "30px 24px", textAlign: "center",
      border: "1px solid #477186", borderRadius: 18, background: "#071625",
      color: "#ebf7ff", font: "18px/1.5 system-ui",
    }}>
      <h2 style={{ margin: "0 0 16px" }}>Rider-Pi · robot fizyczny</h2>
      {connection}
      <video hidden ref={video} muted playsInline />
      <canvas hidden ref={canvas} width={width} height={height} />
      {visionSwitch}
      {vr ? (
        <button style={button} onClick={() => void exitVR()}>Wyjdź z VR</button>
      ) : riderButton}
      <p role="status" style={{ color: "#61f1cf" }}>
        {vr ? <output data-xr-gate="">{gateStatus || "Łączenie z kamerą Ridera…"}</output>
          : !checked ? support : !available ? (quest ? "Wybudź gogle i sprawdź WebXR." : "Otwórz tę stronę w przeglądarce Questa.")
          : usbPanel ? "Quest przez USB · sterowanie klawiaturą PC" : "Podgląd po wejściu do VR · limit wejścia 25%"}
      </p>
      {diagnosis && <p role="alert" style={{ color: "#ffca76" }}>{diagnosis}</p>}
      {usbPanel ? (
        <p>W oknie na PC przytrzymaj spację przez sekundę i puść. Po „Gotowy” użyj jednej strzałki.
          B lub Esc zatrzymuje jazdę i zamyka sesję.</p>
      ) : (
        <p>Puść spusty i wycentruj drążki. Po „Gotowy” samo wychylenie drążka uruchomi napęd.
          <br />{labels.map}</p>
      )}
      {!vr && lastSession}
    </section>
  );
  if (monitorOnly && readAction)
    return <Diagnostics read={readAction} monitor />;
  const panel = (
    <section
      data-quest-launcher={launcher ? "" : undefined}
      style={{
        ...(launcher ? { position: "fixed", inset: 0, zIndex: 10000, overflow: "auto", fontSize: 18 } as const : {}),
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
        {launcher ? "Venom XR · " + (riderLive ? "Rider-Pi" : camera || physical ? "Loona" : labels.title)
          : riderLive ? "Rider-Pi · robot fizyczny" : riderDemo ? "Rider-Pi · DemoPi · bez sprzętu" : physical ? words.title : bench ? "Quest USB · natywny WebXR · symulowane Touch" : nativeTest
          ? "Quest · fizyczne kontrolery Touch na wirtualnym torze"
          : vr && followWithTouch.current
            ? "Trwa automatyczna próba 120 s · zostaw gogle na głowie"
            : vr
              ? (camera ? "Loona · symulacja z obrazem na żywo" : "VR · symulacja")
              : camera
                ? (simulation ? "Loona · symulacja" : "Loona · robot fizyczny")
                : exercise
                ? "Venom XR · Tor treningowy offline"
                : simulation ? "Symulacja · bez ruchu robota" : "Sterowanie robotem"}
      </div>
      {launcher ? (
        <div data-xr-state={stage} data-xr-input={checked ? input : undefined} aria-live="polite"
          style={{ margin: "0 auto 16px", padding: 14, maxWidth: 760,
            border: "1px solid #26465a", borderRadius: 12, background: "#0a1929",
            color: blocked || disconnected ? "#ffca76" : "#c5daec" }}>
          {disconnected ? labels.offline : vr ? labels.active : !checked ? labels.checking
            : !window.isSecureContext ? labels.insecure : blocked ? labels.unsupported : labels.ready}
          {!vr && checked && blocked && !disconnected && (
            <div style={{ marginTop: 10 }}>
              <button type="button" data-xr-retry="" style={button}
                onClick={() => retryVR.current()}>{labels.retry}</button>
            </div>
          )}
        </div>
      ) : connection}
      {chooser && !launcher && (
        <div role="group" aria-label="Tryb sterowania" style={{
          maxWidth: 760, margin: "0 auto 18px", background: "#0a1929", padding: 14,
          border: "1px solid #26465a", borderRadius: 16,
        }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {[false, true].map(option => (
              <button key={String(option)} type="button" data-xr-mode={option ? "simulation" : "physical"}
                aria-pressed={option === simulation} disabled={pending}
                onClick={() => chooseSimulation(option)}
                style={{ ...button, flex: "1 1 190px", padding: "11px 16px",
                  background: option === simulation ? "#134140" : "#081422",
                  borderColor: option === simulation ? "#61f1cf" : "#284659" }}>
                {option ? "Symulacja" : "Robot fizyczny"}
              </button>
            ))}
          </div>
          {checked && !needsVR && !available && !simulation && (
            <div style={{ marginTop: 12 }}>
              <label>Podczas jazdy patrzę na{" "}
                <select data-xr-sight="" disabled={pending} value={directSight ? "direct" : "camera"}
                  style={{ ...button, padding: "7px 12px", fontSize: 16 }}
                  onChange={event => setDirectSight(event.target.value === "direct")}>
                  <option value="camera">obraz z kamery</option>
                  <option value="direct">robota bezpośrednio</option>
                </select>
              </label>
              <div style={{ marginTop: 6, color: "#c5daec" }}>
                {directSight ? "Obserwuj robota przez cały czas. Zanik obrazu nie zatrzyma jazdy."
                  : "Utrata obrazu podczas jazdy zatrzyma robota."}
              </div>
            </div>
          )}
          <p style={{ margin: "12px 0 0", color: "#c5daec" }}>
            {simulation ? (camera ? "Kamera Loony na żywo. Sterowanie działa w symulacji." : "Wybierz ćwiczenie. Napęd robota pozostanie wyłączony.")
              : camera ? "Loona · podgląd kamery. Po połączeniu wybierz sterowanie poniżej."
              : available || needsVR ? "Wybierz robota. Po „Gotowy” wychyl drążek, aby ruszyć. Puść drążki, aby się zatrzymać."
              : "Wybierz robota. Po „Gotowy” użyj W/S lub ←/→, aby ruszyć. Puść klawisze kierunku, aby się zatrzymać."}
          </p>
        </div>
      )}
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
        {idlePhysical && !bench && (
          <>
            <div style={card}>
              <div style={{ marginBottom: 10, color: "#c5daec" }}>{launcher ? "Quest · Touch" : controls}</div>
              {riderButton}
              <div style={{ marginTop: 10 }}>{available || needsVR ? labels.riderHint : "Klawiatura i kamera · limit wejścia 25%"}</div>
            </div>
            <div style={card}>
              <div style={{ marginBottom: 10, color: "#c5daec" }}>{launcher ? "Quest · Touch" : controls}</div>
              <button style={launcher ? { ...panelButton, fontSize: 22 } : panelButton} data-loona-preview="" disabled={!ready} onClick={toggleCamera}>
                {launcher ? labels.loona : "Loona · panel sterowania"}
              </button>
              <div style={{ marginTop: 10 }}>{launcher ? labels.loonaHint
                : <>Otwiera pilota i podgląd. Następnie wybierz {available || needsVR ? "„Steruj Looną w VR”" : "„Steruj Looną z PC”"}</>}</div>
            </div>
          </>
        )}
        {checked && simulation && !trainingOnly && !nativeTest && !vr && !camera && !guided && (
          <button
            data-xr-enter=""
            data-rider-demo=""
            style={{ ...button, borderColor: "#61f1cf" }}
            disabled={!ready}
            title="W panelu Rider wybierz symulowane DemoPi. Bez połączenia z robotem."
            onClick={(event) => toggleVR(event, !available, false, false, "demo")}
          >
            Rider-Pi · DemoPi {available || needsVR ? "w VR" : "w emulatorze"}
          </button>
        )}
        {checked && !simulation && !vr && camera && !exercise && !guided && !trainingOnly && !nativeTest && !bench && (
          <button
            type="button"
            data-xr-enter=""
            data-xr-physical=""
            style={{
              ...button, order: -3, fontSize: 21,
              background: connected ? "#ffca76" : "#253748",
              color: connected ? "#141f2b" : "#aabbcb",
            }}
            disabled={!ready || !connected}
            onClick={(event) => toggleVR(event, !available, false, true)}
          >
            {connected ? (available || needsVR ? words.vr : words.pc) : cameraState === "preview" ? words.noPeer : words.wait}
          </button>
        )}
        {checked && simulation && !vr && (exercise || camera) && (
          <button data-xr-exercise="" aria-pressed={guided} disabled={pending || nativeTest}
            style={{ ...button, borderColor: guided ? "#61f1cf" : "#477186" }}
            onClick={() => setGuided(!guided)}>
            Test Touch na HUD · {guided ? "włączony" : "wyłączony"}
          </button>
        )}
        {checked && !quest && simulation && !nativeTest && !available && !vr && (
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
        {checked && simulation && !trainingOnly && (!available || !camera) && !vr && (
          <button data-xr-exercise="" aria-pressed={exercise} disabled={pending}
            style={{ ...button, borderColor: exercise ? "#61f1cf" : "#477186" }}
            onClick={() => { setExercise(!exercise); setGuided(false); }}>
            {camera ? "Test zabezpieczeń z obrazem Loony" : "Tor treningowy offline"} · {exercise ? "włączony" : "wyłączony"}
          </button>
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
                      onClick={() => void exitVR()}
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
                        {riderLive ? "Rider-Pi · robot fizyczny" : riderDemo ? "Rider-Pi · DemoPi" : physical ? words.title : "Quest 3 · bez jazdy"}
                      </strong>
                    )}
                    {riderLive && (
                      <>
                        <strong data-rider-state={riderPanel?.state ?? "waiting"}>
                          {riderPanel?.state === "armed" ? "Napęd aktywny · limit 25%" :
                            riderPanel?.state === "arming" ? "Czekam na Pi…" :
                            riderPanel?.state === "closed" ? "Sesja zakończona" : "W/S lub ←/→ · limit 25%"}
                        </strong>
                        <button
                          data-rider-stop=""
                          style={{ ...button, padding: "6px 18px", background: "#ae1b34", color: "white" }}
                          onClick={() => riderPanel?.stop()}
                        >STOP · B</button>
                      </>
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
                          {directSight && (riderLive || physical) ? "Widok bezpośredni" : riderLive ? "Kamera Rider-Pi" : riderDemo ? "Obraz DemoPi" : offline
                            ? "Tor WebRTC offline · nadzór serwera"
                            : "Kamera Loony"}{" "}
                          · <output data-xr-gate="">{gateStatus}</output>
                          {(offline || riderDemo || riderLive) && <span data-xr-stats=""> · {stats}</span>}
                        </strong>
                        <div>
                          U przyspiesz · Q hamulec · B STOP · {riderLive ? "W/S jazda · A/D łuk · ←/→ obrót" : physical ? "M wycentruj · Esc wyjdź" : "Przytrzymaj 1 zamrożenie obrazu / 2 brak prawego Touch / 3 utrata łącza"}
                        </div>
                      </div>
                    )}
                    {riderLive ? null : padProfile && padProfile !== "sim" ? (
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
                      onClick={() => void exitVR()}
                    >
                      Wyjdź · Esc
                    </button>
                  </div>
                </>
              )}
            </>,
            document.body,
          )}
        {!trainingOnly && !vr && camera && (
          <button style={button} disabled={pending} onClick={toggleCamera}>{launcher ? labels.back : "Zamknij podgląd"}</button>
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
          hidden={!vr && (!simulation || !available)}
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
          <span>{vr ? labels.exit : bench ? "WebXR · symulowane Touch (F8)" : "Wejdź do VR"}</span>
        </button>
      </div>
      {visionSwitch}
      {quest && chooser && !camera && !riderLive && !riderDemo && checked && (
        <button type="button" data-quest-spatial="" disabled={pending || disconnected}
          style={button} onClick={() => {
            if (!requesting.current && !session.current && !media.current) onSpatialCapture();
          }}>{labels.spatial}</button>
      )}
      {quest && chooser && !camera && checked && (
        <button type="button" data-quest-vision="" disabled={pending || disconnected}
          style={button} onClick={() => void previewQuestCamera()}>{labels.headset}</button>
      )}
      {checked && !quest && simulation && !nativeTest && !vr && !camera && (
        <div data-xr-tools="" role="group" aria-label="Narzędzia deweloperskie" style={{
          maxWidth: 760, margin: "16px auto", display: "flex", flexWrap: "wrap",
          alignItems: "center", justifyContent: "center", gap: 12, padding: 12,
          background: "#0a1929", border: "1px solid #26465a", borderRadius: 12,
        }}>
          <span style={{ color: "#c5daec" }}>Narzędzia deweloperskie · dane testowe</span>
          <button data-xr-enter="" ref={autoButton} style={{ ...button, padding: "8px 14px" }}
            disabled={pending} onClick={(event) => toggleVR(event, true, true)}>
            Autotest offline
          </button>
        </div>
      )}
      {diagnosis && !(physical && vr) && (
        <p role="alert" style={{ color: "#ffca76" }}>
          {diagnosis}
        </p>
      )}
      {launcher && !vr && <p style={{ maxWidth: 760, margin: "16px auto", color: "#c5daec" }}>
        {labels.map}{camera && <> {words.map}</>}
      </p>}
      {!launcher && lastSession}
      {!launcher && !vr && readAction && <Diagnostics read={readAction} />}
      <p
        role="status"
        style={{
          margin: "12px 0",
          fontSize: 15,
          color: message ? "#ffd291" : "#aac4d7",
        }}
      >
        {riderLive && vr && available ? <output data-xr-gate="">{gateStatus}</output> : physical && vr ? gateStatus || words.waitPilot : message ||
          (launcher ? "" : !simulation && camera && !vr && !exercise && !guided ? words.hint : "") ||
          (idlePhysical || launcher ? "" : available && !vr && simulation
            ? "Wskaż „Wejdź do VR” i naciśnij przedni spust palcem wskazującym."
            : support)}
      </p>
      <div
        style={{
          position: "relative",
          display: idlePhysical ? "none" : "block",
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
            riderLive ? "Rider-Pi · kamera na żywo" : riderDemo ? "Rider-Pi · symulacja DemoPi" : physical ? words.title : camera && !vr ? "Kamera Loony" : exercise && !camera
              ? "Symulator offline · " + profiles[robot].name
              : "Kamera Loony i symulator. Kontrolery nie poruszają robotem."
          }
        />
      </div>
      <p hidden={idlePhysical || launcher} style={{ margin: "14px auto", fontSize: 16 }}>
        {riderLive || riderDemo ? driveMap
          : physical || (!simulation && camera && !vr && !exercise && !guided)
            ? <>{driveMap} {input === "keyboard" ? labels.pcCamera : words.map}</>
          : bench ? "Próba USB na torze treningowym. Wejście obu kontrolerów jest generowane automatycznie." : nativeTest
          ? "X/Y trzymaj w lewej dłoni, A/B w prawej. Wybierz „Wejdź do VR”. Po sygnale gotowości przytrzymaj jednocześnie prawy spust i oba drążki (lewy do przodu, prawy w bok). Lewy spust wciśnij dopiero na polecenie hamowania."
          : exercise && !camera
            ? <>Na postoju kliknij lewy drążek (C), wybierz profil w bok i kliknij ponownie.{" "}
              {input === "keyboard"
                ? "W/S jazda · ←/→ obrót · U przyspiesz · Q hamulec · B STOP · Esc wyjście."
                : "Lewy drążek ↕ jazda · prawy ↔ obrót · prawy spust przyspiesza, lewy hamuje · B STOP · X wyjście."}</>
            : available
              ? <>W VR podnieś kontrolery, aby zobaczyć podpowiedzi. W oknie przeglądarki drążki przewijają stronę. {labels.map}</>
              : needsVR ? support : <>Na PC uruchom emulator Quest 3 i użyj klawiatury. {labels.keys}</>}{" "}
        {simulation && !riderLive && !physical && (vr || !camera || exercise || guided) && "Sterowanie działa tylko w symulacji."}
      </p>
    </section>
  );
  // Keep the library view outside the host navigation and its scroll container.
  return launcher ? createPortal(panel, document.body) : panel;
}
