import { superviseFrame, supervisor } from "./supervisor";
import type { Exchange } from "./watchdog";
import { physicalPilot } from "./physical";
import { RiderKeys } from "./rider-keys";
import { RiderTouch } from "./rider-touch";
import { RiderView, type RiderPanel } from "./rider-view";
import { trainingVideo } from "./training-video";
import { createGuide } from "./guide";
import { recorder, touchProbe } from "./telemetry";
import { ResumeProbe } from "./resume";
import { observeMoves, type MoveTiming } from "./move-timing";
import { Trial } from "./trial";
import { SessionCheck } from "./check";
import * as THREE from "three";
import { preview, type Preview } from "./profile-preview";
import {
  ProfilePicker,
  type Robot,
  SafetyGate,
  Simulator,
  hands,
  touchLoss,
  stick,
  type Hands,
} from "./controls";
import { hudVision } from "./hud-vision";
import { drawHUD, width, height, screen } from "./hud";

// Only the offline USB exercise substitutes input. Keep the native XR pose and renderer.
function benchHands(step: number): Hands {
  const drive = [1, 2, 3, 7].includes(step);
  const pad = (trigger: boolean, x: number, y: number) => ({
    mapping: "xr-standard" as const,
    axes: [0, 0, x, y],
    buttons: Array.from({ length: 6 }, (_, index) => {
      const pressed = index === 0 && trigger;
      return { pressed, touched: pressed, value: Number(pressed) };
    }),
  });
  return { left: pad(step === 2, 0, drive ? -1 : 0), right: pad(drive, drive ? 1 : 0, 0) };
}

export async function enter(
  session: XRSession,
  video: HTMLVideoElement,
  live: () => boolean,
  onEnd: (summary: string, completed: boolean) => void,
  trace: (stage: "renderer" | "binding" | "bound" | "frame") => void,
  save: (item: object) => Promise<void>,
  emulate = false,
  display?: (input: Hands) => void,
  exercise?: {
    robot: Robot;
    select: (robot: Robot) => void;
    detail: (sample: Preview) => void;
    exchange: Exchange;
    faults: Set<string>;
    offline: boolean;
    shadow?: boolean;
    physical?: string;
    directSight?: boolean;
    usbKeys?: boolean;
    riderDemo?: boolean;
    vision?: boolean;
    riderDirect?: boolean;
    riderLive?: (panel: RiderPanel) => void;
    guided?: boolean;
    bench?: boolean;
    endurance?: boolean;
    countdown?: (seconds: number) => void;
    advance?: (passed: number) => void;
    report: (status: string, fault?: string) => void;
    stats: (value: string) => void;
  },
) {
  const check = new SessionCheck();
  const bench = exercise?.bench && exercise.offline && exercise.robot === "sim" && !emulate;
  let wakeAt = 0;
  const advance = bench ? (step: number) => {
    if (step === 5 && !wakeAt) {
      wakeAt = performance.now() + 650;
      visibility("hidden");
    }
    if (step === 8 && !closed) void session.end();
  } : emulate && exercise?.offline ? exercise.advance : undefined;
  const endurance = !!advance && exercise?.endurance === true;
  const trial = exercise?.guided ? new Trial(!!advance, endurance) : undefined;
  trace("renderer");
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType("local");
  renderer.setClearColor(0x040b14);
  const scene = new THREE.Scene();
  const guides = {
    left: createGuide(scene, "left"),
    right: createGuide(scene, "right"),
  };
  const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 40);
  scene.fog = new THREE.FogExp2(0x040b14, 0.11);
  const grid = new THREE.GridHelper(36, 60, 0x285069, 0x142d40);
  grid.position.y = -1.65;
  scene.add(grid);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  const hud = new THREE.CanvasTexture(canvas);

  const panel = new THREE.Group();
  scene.add(panel);
  const directSight = !!(emulate && exercise?.directSight && !exercise.offline &&
    !exercise.shadow && !exercise.usbKeys && !trial && !advance && !bench &&
    (exercise.physical || (exercise.riderLive && exercise.riderDirect)));
  const guard = exercise ? new SafetyGate(directSight ? "direct" : true) : undefined;
  let lastImage: number | undefined, imageAt = -Infinity;
  const sim = new Simulator(guard);
  const training = exercise?.offline
    ? trainingVideo(sim, exercise.faults)
    : undefined;
  const timing = training && trial ? new ResumeProbe() : undefined;
  const moves: MoveTiming[] = [];
  const profiler =
    endurance && exercise && typeof PerformanceObserver !== "undefined"
      ? observeMoves(exercise.exchange, moves)
      : undefined;
  // The PC camera drill uses the existing virtual supervisor and in-memory profile only.
  const shadow = emulate && exercise?.shadow && !exercise.offline;
  const device = exercise?.physical && !exercise.offline && !shadow && !trial && !advance && !bench
    ? physicalPilot(exercise.physical, directSight) : undefined;
  const livePanel = !advance && !bench && !trial && !exercise?.offline && !exercise?.riderDemo
    ? exercise?.riderLive : undefined;
  const direct = livePanel && exercise?.riderDirect && !exercise.usbKeys
    ? (emulate ? "pc" : "touch") : undefined;
  const touch = livePanel && !emulate && !direct ? new RiderTouch() : undefined;
  const keys = touch && exercise?.usbKeys ? new RiderKeys() : undefined;
  const inputMode = keys ? "usb" : bench ? "autoVR" : advance ? "autoPC"
    : emulate ? "keyboard" : "touch";
  let panelState: RiderPanel | undefined;
  const rider = exercise && (exercise.riderDemo || livePanel) && !exercise.physical && !shadow && !training && !trial
    ? new RiderView(exercise.faults, livePanel && (value => {
        panelState = value;
        livePanel(value);
      }), direct, directSight, exercise.vision) : undefined;
  const monitor = exercise && (exercise.offline || shadow || device)
    ? supervisor(device?.exchange ?? profiler?.send ?? exercise.exchange, undefined, timing)
    : undefined;
  let permitted = false;
  const picker = exercise?.offline ? new ProfilePicker() : undefined;
  if (rider) sim.robot = "rider";
  else if (exercise?.offline) sim.robot = exercise.robot;
  else if (shadow || device) sim.robot = "loona";
  sim.continuousSteering = !!device;
  let previousDetail = "";
  const local = training || (rider && !livePanel) ? new SessionCheck() : undefined;
  const measurements = livePanel ? check : local;
  const feed = rider ? new THREE.CanvasTexture(rider.canvas) : new THREE.VideoTexture(training?.video ?? video);
  let frameNumber: number | undefined;
  let lastStatus = "";
  const scale = 3.2 / width;
  function plane(
    texture: THREE.Texture,
    w: number,
    h: number,
    transparent: boolean,
  ) {
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.generateMipmaps = false;
    texture.minFilter = THREE.LinearFilter;
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w * scale, h * scale),
      new THREE.MeshBasicMaterial({ map: texture, transparent, fog: false }),
    );
    panel.add(mesh);
    return mesh;
  }
  const vision = exercise?.vision && (device || livePanel)
    ? hudVision(rider ? "rider" : "loona", rider?.canvas ?? video, document.documentElement.lang)
    : undefined;
  const overlay = plane(hud, width, height, true);
  const picture = plane(feed, screen.w, screen.h, false);
  const pointer = vision && new THREE.Raycaster();
  picture.position.x = (screen.x + (screen.w - width) / 2) * scale;
  const angles = new THREE.Euler(0, 0, 0, "YXZ");
  let previous = 0,
    lastHUD = -Infinity,
    closed = false,
    centered = false;
  let lastStats = -Infinity;
  let hidden = 0,
    resumed = 0,
    suspended = false,
    baseJoint = 0,
    baseDual = 0;
  let resumeFrame: number | undefined;
  const trainingStats = local
    ? () => ({
        robot: sim.robot,
        frames: local.frames,
        joint: local.jointSamples,
        dual: local.dualStickSamples,
        hidden,
        resumed,
        afterJoint: resumed ? local.jointSamples - baseJoint : 0,
        afterDual: resumed ? local.dualStickSamples - baseDual : 0,
      })
    : undefined;
  const stats = () =>
    measurements
      ? (livePanel && rider ? "Kamera Pi " + rider.frames + " · Obraz w scenie " + rider.renderedFrames +
          (rider.frames && !rider.renderedFrames ? " · Brak obrazu w scenie" : "") + " · " : "") + "Klatki: " +
        measurements.frames +
        (keys ? " · Klawiatura USB z obrazem: " : livePanel && emulate
          ? " · Klawiatura PC z obrazem: " : " · Oba Touch z obrazem: ") +
        measurements.jointSamples +
        " · Oba drążki z obrazem: " +
        measurements.dualStickSamples +
        " · " +
        (rider ? (livePanel ? "Rider-Pi" : "DemoPi") + " · potwierdzone polecenia ruchu: " + rider.accepted : training?.summary()) +
        " · Wznowienia: " +
        resumed +
        " · Oba drążki po wznowieniu: " +
        (trainingStats?.().afterDual ?? 0)
      : "";
  const probe = exercise ? touchProbe() : undefined;
  const log = recorder(
    check,
    video,
    keys ? item => save({ ...item, usbKeys: true }) : save,
    emulate,
    measurements ? stats : undefined,
    trainingStats,
    probe?.snapshot,
    trial?.snapshot,
    () => {
      const report = timing?.snapshot();
      return report && moves.length ? { ...report, moves } : report;
    },
    livePanel ? rider : undefined,
    device,
  );
  const timeout = advance
    ? window.setTimeout(
        () => void session.end().catch(() => {}),
        endurance ? 150000 : 30000,
      )
    : undefined;
  // An unmounted headset can keep decoding JPEGs after XR frames stop.
  // This indicator runs outside the XR loop and never supplies control input.
  let lastRender = performance.now();
  let stalled = false;
  const renderMonitor = livePanel && !emulate && rider && exercise ? window.setInterval(() => {
    if (closed || rider.error || panelState?.state === "closed") return;
    if (performance.now() - lastRender < 1000 || !rider.frames) return;
    if (!stalled) {
      stalled = true;
      exercise.report((keys ? "USB · " : "") + "Obraz dotarł z Pi · Quest nie odświeża sceny VR");
    }
    log.save("sample");
  }, 500) : undefined;
  function endRider() {
    rider?.close();
  }
  function interrupt() {
    touch?.reset();
    rider?.release();
    sim.pause("przerwa XR");
    monitor?.tick("stop");
    permitted = false;
  }
  function usbStop() {
    rider?.emergencyStop();
    void session.end().catch(() => {});
  }
  function usbInput(event: KeyboardEvent) {
    if (!keys || !event.isTrusted || event.repeat || closed) return;
    event.preventDefault();
    const now = performance.now();
    // Camera startup may block rendering. Begin the idle stream with the first
    // decoded frame. STOP and unexpected keys remain effective throughout.
    if (!rider?.frames && event.code === "F13") return;
    keys.sample(event.code, now, panelState?.state === "ready",
      !!rider?.permitted && !touch?.blocked && !!rider.connected);
    if (keys.expired(now)) usbStop();
  }
  if (keys) window.addEventListener("keydown", usbInput, true);
  function keyStop(event: KeyboardEvent) {
    if (event.repeat || !event.isTrusted) return;
    if (event.type === "keyup") {
      const driving = device
        ? device.direction === "forward" || device.direction === "backward"
        : !!sim.speed;
      const activeKeys = driving ? ["KeyW", "KeyS"] : ["ArrowLeft", "ArrowRight"];
      if (!activeKeys.includes(event.code)) return;
      // Do not wait for another XR frame to brake on keyboard release.
      // U changes only the speed scale and must never end the gesture.
      rider?.release();
      if (device?.movementSent && monitor && sim.ready && !sim.transition) {
        if (monitor.changeDirection() === "waiting") {
          sim.transition = true;
          permitted = false;
        } else interrupt();
      }
      return;
    }
    if (event.code === "KeyB") rider?.emergencyStop();
    if (["KeyQ", "KeyB", "KeyR", "KeyX", "Escape"].includes(event.code)) {
      interrupt();
      if (event.code === "Escape" || event.code === "KeyX") {
        monitor?.close();
        void session.end().catch(() => {});
      }
    }
  }
  if (device || rider) {
    window.addEventListener("pagehide", interrupt);
    if (livePanel) window.addEventListener("pagehide", endRider);
    if (emulate) {
      window.addEventListener("blur", interrupt);
      window.addEventListener("keydown", keyStop, true);
      window.addEventListener("keyup", keyStop, true);
    }
    session.addEventListener("inputsourceschange", interrupt);
  }
  function dispose() {
    if (closed) return;
    closed = true;
    window.removeEventListener("keydown", usbInput, true);
    clearTimeout(timeout);
    clearInterval(renderMonitor);
    renderer.setAnimationLoop(null);
    for (const mesh of [overlay, picture, grid]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    guides.left.dispose();
    guides.right.dispose();
    vision?.stop();
    hud.dispose();
    feed.dispose();
    profiler?.close();
    const ending = rider?.close();
    if (device || rider) {
      window.removeEventListener("pagehide", interrupt);
      window.removeEventListener("pagehide", endRider);
      window.removeEventListener("blur", interrupt);
      window.removeEventListener("keydown", keyStop, true);
      window.removeEventListener("keyup", keyStop, true);
      session.removeEventListener("inputsourceschange", interrupt);
      void device?.stop();
    }
    monitor?.close();
    training?.close();
    renderer.dispose();
    const finish = () => onEnd(log.finish(), trial?.complete ?? false);
    if (livePanel && ending) void ending.then(finish, finish);
    else finish();
  }
  session.addEventListener("end", () => queueMicrotask(dispose), {
    once: true,
  });
  session.addEventListener("visibilitychange", () => visibility(session.visibilityState));
  function visibility(state: XRVisibilityState) {
    if (closed) return;
    const visible = state === "visible";
    if (!visible) vision?.stop();
    if (!visible && keys) return usbStop();
    if (!visible && !suspended) {
      suspended = true;
      hidden++;
      timing?.hide();
    } else if (visible && suspended) {
      suspended = false;
      resumed++;
      baseJoint = local?.jointSamples ?? 0;
      baseDual = local?.dualStickSamples ?? 0;
      const source = training?.video ?? video;
      const quality = source.getVideoPlaybackQuality();
      lastImage = undefined;
      imageAt = -Infinity;
      resumeFrame = rider ? rider.frames : training
        ? training.frames
        : quality.totalVideoFrames - quality.droppedVideoFrames;
      timing?.resume(performance.now(), resumeFrame);
      centered = false;
      if (source.paused && source.srcObject) void source.play().catch(() => {});
    }
    trial?.visibility(state);
    if (!visible) {
      touch?.reset();
      if (livePanel && (panelState?.state === "armed" || panelState?.state === "arming")) endRider();
      else rider?.release();
    }
    if (!visible) probe?.sample({}, "STOP · ukrycie XR");
    log.save(visible ? "visible" : "hidden");
    check.sample(0, undefined, false);
    local?.sample(0, undefined, false);
    picker?.update({}, sim.robot, false);
    sim.step({}, 0);
    monitor?.tick("stop");
    permitted = false;
    previous = 0;
  }
  try {
    trace("binding");
    await renderer.xr.setSession(session);
    trace("bound");
    let rendered = false;
    let exiting = false;
    if (closed) return;
    void rider?.start();
    renderer.setAnimationLoop((time, frame) => {
      if (!frame || closed) return;
      const space = renderer.xr.getReferenceSpace();
      const pose = space && frame.getViewerPose(space);
      const grips: Partial<Record<XRHandedness, DOMPointReadOnly>> = {};
      let aim: XRRigidTransform | undefined;
      if (wakeAt && performance.now() >= wakeAt && session.visibilityState === "visible") {
        wakeAt = 0;
        visibility("visible");
      }
      const nativeInput = !pose || suspended || session.visibilityState !== "visible"
        ? {} : bench && trial ? benchHands(trial.passed)
        : hands(session.inputSources, (source) => {
              const grip = frame.getPose(
                source.gripSpace ?? source.targetRaySpace,
                space!,
              );
              if (grip) grips[source.handedness] = grip.transform.position;
              if (pointer && source.handedness === "right" && source.targetRaySpace)
                aim = frame.getPose(source.targetRaySpace, space!)?.transform;
              return !!grip;
            });
      const nowUSB = performance.now();
      if (keys && (keys.expired(nowUSB) || nativeInput.right?.buttons[5]?.pressed ||
          nativeInput.left?.buttons[4]?.pressed || (!pose && rider?.permitted))) return usbStop();
      const input = keys ? (pose && !suspended && session.visibilityState === "visible"
        ? keys.read(nowUSB) : {}) : nativeInput;
      if (exercise?.faults.has("Digit2")) delete input.right;
      display?.(input);
      for (const side of ["left", "right"] as const)
        guides[side].update(
          input[side],
          grips[side],
          pose?.transform,
          device ? "teleop" : livePanel ? "rider-live" : rider ? "rider-demo" : training ? sim.robot : undefined,
        );
      if (pose) {
        const { orientation: q, position: p } = pose.transform;
        angles.setFromQuaternion(new THREE.Quaternion(q.x, q.y, q.z, q.w));
        if (!centered) {
          panel.rotation.y = angles.y;
          panel.position.set(p.x, p.y, p.z);
          centered = true;
        }
      }
      check.left ||= !!input.left;
      check.right ||= !!input.right;
      if (exiting) return;
      if (input.left?.buttons[4]?.pressed) {
        exiting = true;
        rider?.close();
        probe?.sample(input, "STOP · X / wyjście");
        monitor?.tick("stop");
        if (emulate)
          window.setTimeout(() => {
            if (!closed) void session.end();
          }, 350);
        else void session.end();
        return;
      }
      const seconds = previous ? (time - previous) / 1000 : 1;
      if (exercise && guard) {
        // Faults affect the virtual gate only. Never count synthetic frames as video.
        if (rider) {
          const fresh = rider.connected && !suspended && rider.frames !== resumeFrame;
          if (fresh && frameNumber !== rider.frames) feed.needsUpdate = true;
          frameNumber = fresh ? rider.frames : undefined;
        } else if (training)
          frameNumber =
            suspended || training.frames === resumeFrame
              ? undefined
              : training.frames;
        else if (!exercise.faults.has("Digit1")) {
          const quality =
            live() && !video.paused && video.readyState >= 2
              ? video.getVideoPlaybackQuality()
              : undefined;
          const delivered = quality
            ? quality.totalVideoFrames - quality.droppedVideoFrames
            : undefined;
          frameNumber =
            suspended || delivered === resumeFrame ? undefined : delivered;
        }
        if (frameNumber && frameNumber !== lastImage) {
          lastImage = frameNumber;
          imageAt = time;
        }
        // A brief video callback gap can reuse only the remaining lifetime
        // of a previously decoded frame. Never advance the frame counter.
        const recentImage = !!device && time >= imageAt && time - imageAt < 300;
        const observedFrame = frameNumber ?? (recentImage ? lastImage : undefined);
        const selected = picker?.update(
          input,
          sim.robot,
          guard.neutral && !suspended,
        );
        if (selected && selected !== sim.robot) {
          sim.select(selected);
          exercise.select(selected);
        } else if (picker?.choice) sim.pause("wybór profilu");
        else
          sim.step(
            input,
            seconds,
            {
              time,
              frame: observedFrame,
              connected:
                !exercise.faults.has("Digit3") &&
                !suspended && !document.hidden && session.visibilityState === "visible" &&
                (rider ? !rider.error : training ? training.connected : directSight || recentImage || live()),
            },
            rider ? rider.permitted && !touch?.blocked : !monitor || (permitted && monitor.permitted),
          );
        timing?.sample(performance.now(), training?.frames);
        device?.sample(sim, input, observedFrame);
        const result = superviseFrame(sim, monitor);
        permitted = result.permitted;
        const neutral = guard.neutral && frameNumber !== undefined &&
          !stick(input.left).some(Boolean) && !stick(input.right).some(Boolean);
        let status = rider ? rider.update(sim, input) : result.status;
        if (touch && !rider?.error && panelState?.state !== "closed") {
          const hint = touch.update(panelState, input, time, neutral);
          if (hint && !status.startsWith("STOP")) status = hint;
        } else if (livePanel && panelState?.state === "closed" && !rider?.error) {
          status = "STOP · sesja zamknięta · wyjdź przez X";
        }
        if (device && monitor) {
          if (device.error) status = device.error;
          else if (permitted) status = device.text.driving + " · " + device.accepted + "/40";
          else if (status === "Czekam na nadzór serwera") status = device.text.waitPilot;
          else if (status === "STOP · brak zgody serwera") {
            const reason = monitor.diagnostic;
            status = "STOP · " + (reason === "wygasła zgoda serwera" ? "przerwa w komunikacji z pilotem" : reason);
          }
          else if (status === "STOP · przycisk") status = input.right?.buttons[5]?.pressed ? "STOP · B" : "STOP · A";
        }
        if (direct === "pc" || (device && inputMode === "keyboard")) {
          status = status.replace("wychyl drążek", "W/S lub ←/→ · U przyspiesza")
            .replace("puść spusty i wycentruj drążki", "puść klawisze jazdy")
            .replace("Wychyl lewy drążek w przód lub w tył", "W/S · dodaj A/D, aby skręcić");
        }
        if (keys) {
          if (!rider?.frames && !rider?.error) status = "Czekam na obraz Rider-Pi";
          status = status.replace("Pokaż oba kontrolery Touch", "Czekam na klawiaturę")
            .replace("oba boczne chwyty", "SPACJĘ").replace("oba chwyty", "SPACJĘ")
            .replace("Puść chwyty i spusty · wycentruj drążki", "Puść SPACJĘ")
            .replace("wychyl drążek", "użyj jednej strzałki");
        }
        if (inputMode === "touch" && (device || livePanel) &&
            (status === "STOP · brak kontrolera" || status === "Pokaż oba kontrolery Touch")) {
          status = touchLoss(input) || status;
        }
        if (probe && !suspended) {
          const active = stick(input.left).some(Boolean);
          let reason = status;
          if (monitor && reason === "STOP · brak zgody serwera")
            reason = "STOP · " + monitor.diagnostic;
          if (monitor && reason === "Czekam na nadzór serwera")
            reason = "Nadzór · " + monitor.diagnostic;
          if (reason === "STOP · brak kontrolera" && inputMode === "touch")
            reason = touchLoss(input) || reason;
          if (reason === "STOP · przycisk")
            reason = input.right?.buttons[5]?.pressed
              ? "STOP · B"
              : "STOP · A / reset";
          probe.sample(
            input,
            reason,
            active && stick(input.right).some(Boolean),
          );
        }
        if (directSight && (!frameNumber || time - imageAt >= 300) &&
            !rider?.error && !device?.error && !status.startsWith("STOP")) {
          status = "Brak obrazu · " + status;
        }
        if (status !== lastStatus) {
          lastStatus = status;
          exercise.report(keys ? "USB · " + status : status, rider?.error || device?.error);
        }
      } else sim.step(input, seconds);
      check.movement ||= sim.moving;
      check.stop ||= !!input.right?.buttons[5]?.pressed;
      previous = time;
      for (const mesh of [overlay, picture]) {
        mesh.position.z = -sim.distance - (mesh === picture ? 0.002 : 0);
        mesh.position.y =
          sim.height -
          (mesh === picture ? (screen.y + (screen.h - height) / 2) * scale : 0);
      }
      if (vision && pointer) {
        let cursor;
        if (aim && picture.visible) {
          picture.updateWorldMatrix(true, false);
          pointer.ray.origin.copy(aim.position);
          pointer.ray.direction.set(0, 0, -1).applyQuaternion(aim.orientation);
          const uv = pointer.intersectObject(picture, false)[0]?.uv;
          if (uv) cursor = { x: uv.x, y: 1 - uv.y };
        }
        const { left, right } = nativeInput;
        vision.point(cursor, !!left?.buttons[5]?.pressed, !left || !right || !aim ||
          !picture.visible || right.buttons[4].pressed || right.buttons[5].pressed ||
          left.buttons[0].pressed || left.buttons[0].value > 0.1);
      }
      const counts = local ?? check;
      const before = counts.jointSamples;
      const redraw = time - lastHUD >= 50;
      if (redraw) {
        const quality =
          !training &&
          live() &&
          !video.paused &&
          video.readyState >= 2 &&
          session.visibilityState === "visible"
            ? video.getVideoPlaybackQuality()
            : undefined;
        const bothSticks =
          stick(input.left).some(Boolean) && stick(input.right).some(Boolean);
        const cameraVisible = check.sample(
          time,
          livePanel ? frameNumber : quality
            ? quality.totalVideoFrames - quality.droppedVideoFrames
            : undefined,
          !!input.left && !!input.right,
          sim.moving,
          bothSticks,
        );
        picture.visible = local
          ? local.sample(
              time,
              exercise?.faults.has("Digit3") ? undefined : frameNumber,
              !!input.left && !!input.right,
              sim.moving,
              bothSticks,
            )
          : cameraVisible && (!device || time - imageAt < 300);
      }
      if (trial && !suspended) {
        const [lx, ly] = stick(input.left),
          [rx, ry] = stick(input.right);
        trial.sample({
          time,
          fresh: counts.jointSamples > before,
          tracked: !!input.left && !!input.right,
          neutral: sim.guard.neutral && !lx && !ly && !rx && !ry,
          forward: ly,
          side: rx,
          gas: input.right?.buttons[0]?.value ?? NaN,
          brake: input.left?.buttons[0]?.value ?? NaN,
          moving: sim.moving,
          status: lastStatus,
        });
        advance?.(trial.passed);
        if (endurance) exercise?.countdown?.(trial.secondsLeft(time));
      }
      if (redraw) {
        if (measurements && time - lastStats >= 500) {
          exercise?.stats(stats());
          lastStats = time;
        }
        log.save(
          "sample",
          Number(!!input.left) +
            2 * Number(!!input.right) +
            4 * Number(!local && picture.visible),
        );
        const sample = training || shadow ? preview(sim) : undefined;
        const key = JSON.stringify(sample ?? null);
        if (emulate && key !== previousDetail) {
          previousDetail = key;
          exercise?.detail(sample);
        }
        const visionVisible = picture.visible && !suspended && session.visibilityState === "visible";
        drawHUD(
          ctx,
          sim,
          input,
          picture.visible,
          true,
          Math.round((-angles.y * 180) / Math.PI),
          Math.round((angles.x * 180) / Math.PI),
          !!training,
          exercise ? lastStatus : undefined,
          picker?.choice,
          sample,
          trial?.snapshot(),
          device,
          !!rider,
          !!livePanel,
          inputMode,
          vision?.header(visionVisible),
        );
        if (visionVisible)
          vision?.draw(ctx, screen);
        else vision?.stop();
        hud.needsUpdate = true;
        lastHUD = time;
      }
      renderer.render(scene, camera);
      if (livePanel && pose && session.visibilityState === "visible") {
        lastRender = performance.now();
        rider?.rendered(picture.visible ? frameNumber : undefined);
        if (stalled) {
          stalled = false;
          lastStatus = "";
        }
      }
      if (!rendered && pose && session.visibilityState === "visible") {
        rendered = true;
        trace("frame");
      }
    });
  } catch (error) {
    await session.end().catch(() => {});
    dispose();
    throw error;
  }
}
