export type Stage =
  | "camera"
  | "outside"
  | "ready"
  | "unsupported"
  | "pointer"
  | "cancel"
  | "click"
  | "request"
  | "waiting"
  | "granted"
  | "import"
  | "renderer"
  | "binding"
  | "bound"
  | "frame"
  | "ended"
  | "rejected"
  | "failed";
export function traceEntry() {
  const id = crypto.randomUUID?.() ?? "00000000-0000-0000-0000-000000000000";
  const start = performance.now();
  let seq = 0;
  return (stage: Stage, trusted = false, error?: unknown) => {
    const policy = (
      document as Document & {
        featurePolicy?: { allowsFeature: (key: string) => boolean };
      }
    ).featurePolicy;
    const name =
      error instanceof Error || error instanceof DOMException
        ? error.name
        : error
          ? "Unknown"
          : "";
    const item = {
      id,
      seq: ++seq,
      stage,
      elapsedMs: Math.round(performance.now() - start),
      trusted,
      activation: !!navigator.userActivation?.isActive,
      secure: window.isSecureContext,
      focus: document.hasFocus(),
      visible: !document.hidden,
      xr: !!navigator.xr,
      policy: policy?.allowsFeature("xr-spatial-tracking") ?? null,
      error: /^[A-Za-z]{1,48}$/.test(name) ? name : "",
    };
    try {
      const k = "venom.xr.entry.v1";
      const old = JSON.parse(localStorage.getItem(k) || "[]");
      localStorage.setItem(k, JSON.stringify([...old.slice(-59), item]));
    } catch {
      /* Storage may be disabled. */
    }
    if (document.querySelector('meta[name="venom-xr-telemetry"]')) {
      void fetch("/xr/entry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(item),
        keepalive: true,
      }).catch(() => {});
    }
  };
}
