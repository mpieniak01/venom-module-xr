import type { Exchange } from "./watchdog";

// Keep STOP independent of the Next.js action queue. Do not retry stale pulses.
export const exchange: Exchange = async (pulse) => {
  const response = await fetch("/xr/supervision", {
    method: "POST",
    mode: "same-origin",
    redirect: "error",
    cache: "no-store",
    keepalive: pulse.intent === "stop",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(pulse),
  });
  if (response.status !== 200) throw new Error("Brak odpowiedzi nadzoru XR");
  const grant = await response.json();
  if (
    !grant ||
    typeof grant.token !== "string" ||
    !/^[0-9a-f-]{36}$/.test(grant.token) ||
    !["ready", "locked", "moving", "held"].includes(grant.state) ||
    (grant.state !== "locked" &&
      grant.state !==
        { neutral: "ready", move: "moving", hold: "held", stop: "locked" }[
          pulse.intent
        ])
  )
    throw new Error("Nieprawidłowa odpowiedź nadzoru XR");
  return { token: grant.token, state: grant.state };
};
