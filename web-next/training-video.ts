import { localRTC, frameTiming } from "./local-rtc";
import type { Simulator } from "./controls";

// Only locally generated pixels. Count frames presented by the browser, never timer ticks.
export function trainingVideo(sim: Simulator, faults: Set<string>) {
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 480;
  const c = canvas.getContext("2d")!;
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  const stream = canvas.captureStream(0);
  const track = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack;
  const timing = frameTiming();
  const rtc = localRTC(track, video);
  let frames = 0,
    sequence = 0;
  function presented() {
    if (timing.receive(video)) frames++;
    callback = video.requestVideoFrameCallback(presented);
  }
  let callback = video.requestVideoFrameCallback(presented);
  const sky = c.createLinearGradient(0, 0, 0, 188);
  sky.addColorStop(0, "#08182c");
  sky.addColorStop(1, "#286077");
  function paint() {
    rtc.setPaused(faults.has("Digit3"));
    if (faults.has("Digit1") || faults.has("Digit3")) return;
    // Tilt the virtual camera inside the course, keeping the VR panel fixed.
    c.save();
    c.translate(0, Math.tan((sim.pitch * Math.PI) / 180) * 275);
    c.fillStyle = sky;
    c.fillRect(0, -180, 640, 368);
    c.fillStyle = "#102838";
    c.fillRect(0, 188, 640, 472);
    const sin = Math.sin(sim.heading),
      cos = Math.cos(sim.heading);
    const markers = [];
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8;
      const x = 2.1 * Math.sin(a) - sim.x,
        y = 2.1 * Math.cos(a) - sim.y;
      const z = x * sin + y * cos;
      if (z > 0.25)
        markers.push({ z, u: 320 + (390 * (x * cos - y * sin)) / z, i });
    }
    for (const { z, u, i } of markers.sort((a, b) => b.z - a.z)) {
      c.save();
      c.translate(u, 188 + 144 / z);
      c.scale(1 / z, 1 / z);
      c.fillStyle = i % 4 ? "#50dcca" : "#ffba61";
      c.fillRect(-28, -148, 56, 148);
      c.fillStyle = "#0a2132";
      c.fillRect(-28, -91, 56, 12);
      c.font = "bold 32px sans-serif";
      c.textAlign = "center";
      c.fillText(String(i + 1).padStart(2, "0"), 0, -107);
      c.restore();
    }
    c.restore();
    c.fillStyle = "#fff";
    c.fillRect(306, 239, 28, 2);
    c.fillRect(319, 226, 2, 28);
    c.font = "bold 18px monospace";
    sequence++;
    if (sim.robot === "sim") {
      c.fillText("TOR XR   /   OFFLINE", 24, 36);
      c.fillText("KLATKA " + String(sequence).padStart(5, "0"), 475, 36);
    }
    c.fillStyle = "#091926";
    c.fillRect(0, 414, 640, 66);
    c.fillStyle = "#cbeefa";
    c.fillText(
      "X " +
        sim.x.toFixed(2) +
        "    Y " +
        sim.y.toFixed(2) +
        "    KURS " +
        Math.round(((sim.heading * 180) / Math.PI) % 360) +
        "°",
      24,
      452,
    );
    c.fillStyle = "#61f1cf";
    c.fillRect(12 + 600 * (0.5 + 0.5 * Math.sin(sequence / 14)), 404, 16, 6);
    timing.stamp(c, sequence);
    track.requestFrame();
  }
  paint();
  const timer = window.setInterval(paint, 50);

  return {
    video,
    get connected() {
      return rtc.connected;
    },
    summary: timing.summary,
    get frames() {
      return frames || undefined;
    },
    close() {
      window.clearInterval(timer);
      video.cancelVideoFrameCallback(callback);
      track.stop();
      rtc.close();
    },
  };
}
