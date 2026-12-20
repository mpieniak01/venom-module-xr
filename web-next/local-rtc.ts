/** In-page signaling only. No external ICE servers, device discovery or media requests. */
export function localRTC(track: MediaStreamTrack, video: HTMLVideoElement) {
  const tx = new RTCPeerConnection({ iceServers: [] });
  const rx = new RTCPeerConnection({ iceServers: [] });
  const sender = tx.addTrack(track);
  let closed = false,
    failed = false,
    paused = false;
  const fail = () => {
    if (!closed) failed = true;
  };
  for (const [from, to] of [
    [tx, rx],
    [rx, tx],
  ]) {
    const pending: RTCIceCandidate[] = [];
    from.onicecandidate = ({ candidate }) => {
      if (!candidate || closed) return;
      if (!to.remoteDescription) pending.push(candidate);
      else void to.addIceCandidate(candidate).catch(fail);
    };
    to.onsignalingstatechange = () => {
      if (to.remoteDescription && !closed)
        for (const candidate of pending.splice(0))
          void to.addIceCandidate(candidate).catch(fail);
    };
  }
  rx.ontrack = ({ track: received }) => {
    if (closed) return;
    video.srcObject = new MediaStream([received]);
    void video.play().catch(fail);
  };
  async function connect() {
    await tx.setLocalDescription(await tx.createOffer());
    await rx.setRemoteDescription(tx.localDescription!);
    await rx.setLocalDescription(await rx.createAnswer());
    await tx.setRemoteDescription(rx.localDescription!);
  }
  void connect().catch(fail);
  return {
    get connected() {
      return (
        !closed &&
        !failed &&
        !paused &&
        rx.connectionState === "connected" &&
        tx.connectionState === "connected"
      );
    },
    setPaused(value: boolean) {
      if (value === paused || closed) return;
      paused = value;
      void sender.replaceTrack(value ? null : track).catch(fail);
    },
    close() {
      closed = true;
      tx.close();
      rx.close();
      video.srcObject = null;
    },
  };
}

// A sequence and its complement survive lossy encoding. Match decoded pixels
// with their own paint time instead of guessing from the latest sent frame.
export function frameTiming() {
  const sent = new Map<number, number>();
  const samples: number[] = [];
  const strip = document.createElement("canvas");
  strip.width = 320;
  strip.height = 1;
  const reader = strip.getContext("2d", { willReadFrequently: true })!;
  let last = -1;
  return {
    stamp(ctx: CanvasRenderingContext2D, sequence: number) {
      const id = sequence & 65535;
      for (let bit = 0; bit < 32; bit++) {
        const white = Boolean(id & (1 << bit % 16)) !== bit >= 16;
        ctx.fillStyle = white ? "white" : "black";
        ctx.fillRect(bit * 10, 468, 10, 12);
      }
      sent.set(id, performance.now());
      sent.delete((id - 128) & 65535);
    },
    receive(video: HTMLVideoElement) {
      reader.drawImage(
        video,
        0,
        video.videoHeight * 0.9875,
        video.videoWidth / 2,
        1,
        0,
        0,
        320,
        1,
      );
      const pixels = reader.getImageData(0, 0, 320, 1).data;
      const white = (i: number) => pixels[4 * (10 * i + 5)] > 127;
      let id = 0;
      for (let bit = 0; bit < 16; bit++) {
        if (white(bit) === white(bit + 16)) return false;
        if (white(bit)) id |= 1 << bit;
      }
      const start = sent.get(id);
      if (start === undefined || start <= last) return false;
      last = start;
      samples.push(performance.now() - start);
      if (samples.length > 600) samples.shift();
      return true;
    },
    summary() {
      if (!samples.length) return "WebRTC · oczekiwanie na obraz";
      const sorted = [...samples].sort((a, b) => a - b);
      const p = (n: number) =>
        Math.round(sorted[Math.ceil(sorted.length * n) - 1]);
      return (
        "WebRTC · n=" +
        samples.length +
        " · p50 " +
        p(0.5) +
        " ms · p95 " +
        p(0.95) +
        " ms · maks. " +
        p(1) +
        " ms"
      );
    },
  };
}
