import type { Exchange } from "./watchdog";

// Opt-in endurance diagnostics. Only durations from one clock are subtracted.
// Each row holds sequence, total, pre-request, TTFB, upstream, body, JS tail.
// Streaming can resolve an action before responseEnd. In that case tail is 0.
export type MoveTiming = number[];
export function observeMoves(exchange: Exchange, rows: MoveTiming[]) {
  const active = new Map<
    number,
    {
      start: number;
      reply?: number;
      entry?: PerformanceResourceTiming;
      server?: number;
    }
  >();
  let seq = 0;
  function collect(id: number) {
    const m = active.get(id);
    if (!m?.entry || m.reply === undefined || m.server === undefined) return;
    active.delete(id);
    const e = m.entry;
    if (e.requestStart < m.start || e.responseStart < e.requestStart) return;
    rows.push(
      [
        id,
        m.reply - m.start,
        e.requestStart - m.start,
        e.responseStart - e.requestStart,
        m.server,
        e.responseEnd - e.responseStart,
        Math.max(0, m.reply - e.responseEnd),
      ].map(Math.round),
    );
    rows.sort((a, b) => b[1] - a[1]);
    if (rows.length > 5) rows.pop();
  }
  const observer = new PerformanceObserver((list) => {
    for (const resource of list.getEntries()) {
      const entry = resource as PerformanceResourceTiming;
      const tag = entry.serverTiming?.find((t) => t.name === "xr");
      if (!tag) continue;
      const id = Number(tag.description);
      const m = active.get(id);
      if (!m) continue;
      m.entry = entry;
      m.server = tag.duration;
      collect(id);
    }
  });
  observer.observe({ entryTypes: ["resource"] });
  const send: Exchange = (pulse) => {
    if (pulse.intent !== "move") return exchange(pulse);
    const id = ++seq;
    active.delete(id - 64);
    active.set(id, { start: performance.now() });
    const tagged = { ...pulse, probe: id };
    const result = exchange(tagged);
    // Observe late responses too. Never replace or await the control promise.
    void result.then(
      () => {
        const m = active.get(id);
        if (m) {
          m.reply = performance.now();
          collect(id);
        }
      },
      () => active.delete(id),
    );
    return result;
  };
  return { send, close: () => observer.disconnect() };
}
