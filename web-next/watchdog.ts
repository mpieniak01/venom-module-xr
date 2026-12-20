export const leaseMs = 350;
export type Intent = "stop" | "neutral" | "hold" | "move";
export type Pulse = { token: string; intent: Intent };
export type Grant = {
  token: string;
  state: "locked" | "ready" | "held" | "moving";
};
export type Exchange = (pulse: Pulse) => Promise<Grant>;

// One Node process owns the simulated output. No hardware adapter.
export function createReceiver(now = () => performance.now()) {
  const slots = new Map<
    string,
    {
      state: Grant["state"];
      issued: number;
      until: number;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  function expire(token: string) {
    const slot = slots.get(token);
    if (!slot) return;
    const remaining = slot.until - now();
    if (remaining > 0) {
      slot.timer = setTimeout(() => expire(token), Math.ceil(remaining));
      return;
    }
    slots.delete(token);
  }
  function accept(pulse: Pulse): Grant {
    if (
      !pulse ||
      typeof pulse.token !== "string" ||
      pulse.token.length > 36 ||
      !["stop", "neutral", "hold", "move"].includes(pulse.intent)
    )
      throw new Error("Nieprawidłowy sygnał XR");
    const time = now();
    const previous = slots.get(pulse.token);
    if (previous) {
      clearTimeout(previous.timer);
      slots.delete(pulse.token);
    }
    if (slots.size >= 64) throw new Error("Limit sesji XR");
    const fresh = previous && time < previous.until;
    let state: Grant["state"] = "locked";
    if (fresh) {
      if (pulse.intent === "neutral") state = "ready";
      else if (previous.state !== "locked") {
        if (pulse.intent === "move") state = "moving";
        if (pulse.intent === "hold") state = "held";
      }
    }
    // A delayed movement packet can never buy a full new lease on arrival.
    const until =
      state === "moving" && previous
        ? previous.issued + leaseMs
        : time + leaseMs;
    const token = crypto.randomUUID();
    const timer = setTimeout(() => expire(token), Math.ceil(until - time));
    slots.set(token, { state, issued: time, until, timer });
    return { token, state };
  }
  return {
    accept,
    moving: () => {
      const time = now();
      return Array.from(slots.values()).some(
        (s) => s.state === "moving" && time < s.until,
      );
    },
  };
}
