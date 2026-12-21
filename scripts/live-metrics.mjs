// Injected only into the isolated Playwright test context, before the panel loads.
export function installProbe() {
  let peer;
  const transitions = [];
  function record(state) {
    if (transitions.length < 64) transitions.push({ at: performance.now(), state });
  }
  const proto = RTCPeerConnection.prototype;
  const original = proto.addTransceiver;
  proto.addTransceiver = function (...args) {
    const transceiver = original.apply(this, args);
    if (args[0] === "video" && args[1]?.direction === "recvonly") {
      peer = this;
      this.addEventListener("connectionstatechange", () => record("rtc:" + this.connectionState));
      this.addEventListener("iceconnectionstatechange", () => record("ice:" + this.iceConnectionState));
      this.addEventListener("track", ({ track }) => {
        if (track.kind !== "video") return;
        for (const type of ["mute", "unmute", "ended"])
          track.addEventListener(type, () => record("track:" + type));
      });
    }
    return transceiver;
  };
  const stats = async () => {
    const all = await peer?.getStats();
    if (!all) return null;
    const inbound = [...all.values()].find(
      (s) => s.type === "inbound-rtp" && s.kind === "video",
    );
    if (!inbound) return null;
    const pair = all.get(all.get(inbound.transportId)?.selectedCandidatePairId);
    const {
      id,
      framesDecoded,
      framesDropped,
      packetsReceived,
      packetsLost,
      freezeCount,
      totalFreezesDuration,
      jitterBufferDelay,
      jitterBufferEmittedCount,
    } = inbound;
    return {
      id,
      framesDecoded,
      framesDropped,
      packetsReceived,
      packetsLost,
      freezeCount,
      totalFreezesDuration,
      jitterBufferDelay,
      jitterBufferEmittedCount,
      rtt: pair?.currentRoundTripTime,
      jitter: inbound.jitter,
    };
  };
  const keys = {
    KeyW: [
      "leftStick",
      '[data-pad="left"] [data-axes]',
      "axes",
      "0,100",
      "0,0",
    ],
    ArrowRight: [
      "rightStick",
      '[data-pad="right"] [data-axes]',
      "axes",
      "100,0",
      "0,0",
    ],
    KeyQ: [
      "brake",
      '[data-pad="left"] [data-control="trigger"]',
      "value",
      "100",
      "0",
    ],
    KeyU: [
      "gas",
      '[data-pad="right"] [data-control="trigger"]',
      "value",
      "100",
      "0",
    ],
  };
  let active = false,
    start,
    before,
    video,
    token,
    lastPresented,
    firstVideo,
    click,
    latest,
    target;
  const events = [],
    pending = new Map(),
    frames = [],
    network = [];
  function key(e) {
    if (!active || e.repeat || !Object.hasOwn(keys, e.code)) return;
    const [name, selector, field, on, off] = keys[e.code];
    const down = e.type === "keydown";
    const item = {
      name,
      down,
      time: performance.now(),
      selector,
      field,
      value: down ? on : off,
    };
    events.push(item);
    pending.delete(e.code);
    if (document.querySelector(selector)?.dataset[field] !== item.value)
      pending.set(e.code, item);
  }
  window.addEventListener("keydown", key, true);
  window.addEventListener("keyup", key, true);
  const observer = new MutationObserver(() => {
    for (const [code, item] of pending) {
      if (
        document.querySelector(item.selector)?.dataset[item.field] !==
        item.value
      )
        continue;
      item.ms = performance.now() - item.time;
      item.withFrame = performance.now() - latest < 300;
      pending.delete(code);
    }
  });
  const frame = (now, m) => {
    firstVideo ??= now;
    latest = now;
    if (active)
      frames.push({
        t: m.presentationTime,
        display: m.expectedDisplayTime,
        received: m.receiveTime,
        capture: m.captureTime,
        decode: m.processingDuration,
      });
    token = video.requestVideoFrameCallback(frame);
  };
  window.phase4 = {
    arm() {
      video = document.querySelector("video");
      document.addEventListener(
        "click",
        () => {
          click = performance.now();
        },
        { once: true, capture: true },
      );
      for (const type of ["emptied", "error", "waiting", "playing", "pause"])
        video.addEventListener(type, () => record("video:" + type));
      token = video.requestVideoFrameCallback(frame);
    },
    async start() {
      before = await stats();
      target = peer;
      start = performance.now();
      lastPresented = video.getVideoPlaybackQuality();
      observer.observe(document.body, {
        subtree: true,
        attributes: true,
        attributeFilter: ["data-axes", "data-value"],
      });
      active = true;
    },
    async poll() {
      const v = await stats();
      if (v) network.push(v);
    },
    async stop() {
      active = false;
      const end = performance.now();
      const quality = video.getVideoPlaybackQuality();
      video.cancelVideoFrameCallback(token);
      observer.disconnect();
      const after = await stats();
      return {
        firstFrameMs: firstVideo - click,
        start,
        end,
        frames,
        events,
        network,
        before,
        after,
        transitions: transitions.map(({ at, state }) => ({ ms: Math.round(at - start), state })),
        changed: peer !== target,
        total: quality.totalVideoFrames - lastPresented.totalVideoFrames,
        dropped: quality.droppedVideoFrames - lastPresented.droppedVideoFrames,
      };
    },
  };
}

const round = (x) => Math.round(x * 100) / 100;
export function distribution(values) {
  const valid = values
    .filter((x) => Number.isFinite(x) && x >= 0)
    .sort((a, b) => a - b);
  if (!valid.length) return { n: 0 };
  const p = (q) => round(valid[Math.ceil(valid.length * q) - 1]);
  return { n: valid.length, p50: p(0.5), p95: p(0.95), max: p(1) };
}
export function summarize(raw) {
  const { frames, events, network, before, after, start, end, total, dropped } =
    raw;
  const span = end - start;
  const gaps = [...frames.map((f) => f.t), end].map(
    (t, i) => t - (i ? frames[i - 1].t : start),
  );
  const controls = {};
  for (const name of ["leftStick", "rightStick", "brake", "gas"]) {
    const inputs = events.filter((e) => e.name === name);
    controls[name] = {
      expected: inputs.length,
      missed: inputs.filter((e) => !Number.isFinite(e.ms)).length,
      fresh: inputs.filter((e) => e.withFrame).length,
      press: distribution(inputs.filter((e) => e.down).map((e) => e.ms)),
      release: distribution(inputs.filter((e) => !e.down).map((e) => e.ms)),
    };
  }
  const countersValid = Number.isSafeInteger(total) && Number.isSafeInteger(dropped) &&
    total >= dropped && dropped >= 0 && span > 0;
  const stable =
    countersValid &&
    !!before &&
    !!after &&
    !raw.changed &&
    before.id === after.id &&
    network.every((x) => x.id === before.id);
  const diff = (k) =>
    stable && Number.isFinite(after[k] - before[k])
      ? after[k] - before[k]
      : null;
  const emitted = diff("jitterBufferEmittedCount"),
    buffer = diff("jitterBufferDelay");
  return {
    durationMs: round(span),
    firstFrameMs: raw.firstFrameMs >= 0 ? round(raw.firstFrameMs) : null,
    countersValid,
    total: countersValid ? total : null,
    dropped: countersValid ? dropped : null,
    fps: countersValid ? round((1000 * (total - dropped)) / span) : null,
    transitions: raw.transitions ?? [],
    trailingGapMs: round(gaps.at(-1)),
    callbacks: frames.length,
    frameIntervalMs: distribution(gaps.slice(1, -1)),
    stalls300: gaps.filter((g) => g >= 300).length,
    longestGapMs: round(Math.max(...gaps)),
    receiveToDisplayMs: distribution(
      frames.map((f) => (f.received > 0 ? f.display - f.received : NaN)),
    ),
    estimatedCaptureToDisplayMs: distribution(
      frames.map((f) =>
        f.capture > 0 && f.capture <= f.received ? f.display - f.capture : NaN,
      ),
    ),
    processingMs: distribution(frames.map((f) => 1000 * f.decode)),
    stableStream: stable,
    decoded: diff("framesDecoded"),
    rtcDropped: diff("framesDropped"),
    packets: diff("packetsReceived"),
    lost: diff("packetsLost"),
    freezes: diff("freezeCount"),
    freezeSeconds: diff("totalFreezesDuration"),
    meanJitterBufferMs:
      emitted > 0 && buffer !== null ? round((1000 * buffer) / emitted) : null,
    jitterMs: distribution(network.map((s) => s.jitter * 1000)),
    rttMs: distribution(network.map((s) => s.rtt * 1000)),
    controls,
  };
}

export async function measure(page, durationMs = 30000, shadow = false) {
  const counts = { cycles: 0, movingCycles: 0, brakedCycles: 0, lockedCycles: 0 };
  const check = (status, command) => page.evaluate(([status, command]) =>
    document.querySelector("[data-xr-gate]")?.textContent?.includes(status) &&
    document.querySelector("[data-xr-preview]")?.textContent?.includes(command),
    [status, command],
  );
  await page.evaluate(() => window.phase4.start());
  const until = performance.now() + durationMs;
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  for (let i = 0; performance.now() < until; i++) {
    for (const k of ["u", "w", "ArrowRight"]) await page.keyboard.down(k);
    await delay(shadow ? 550 : 320);
    if (shadow) {
      counts.cycles++;
      if (await check("Ruch wirtualny", "/movements · forward")) counts.movingCycles++;
    }
    await page.keyboard.down("q");
    await delay(200);
    if (shadow) {
      if (await check("STOP · hamulec", "/stop")) counts.brakedCycles++;
      await page.keyboard.up("q");
      await delay(220);
      if (await check("puść spusty", "/stop")) counts.lockedCycles++;
      if (counts.cycles % 20 === 0) console.log("5P", counts);
    }
    const release = shadow ? ["ArrowRight", "w", "u"] : ["ArrowRight", "w", "u", "q"];
    for (const k of release) await page.keyboard.up(k);
    if (i % 2 === 0) await page.evaluate(() => window.phase4.poll());
    await delay(260);
  }
  const result = summarize(await page.evaluate(() => window.phase4.stop()));
  return shadow ? { ...result, ...counts } : result;
}
