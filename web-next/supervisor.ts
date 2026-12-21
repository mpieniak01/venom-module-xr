import { leaseMs, type Exchange, type Intent, type Grant } from "./watchdog";
import type { Simulator } from "./controls";

import type { ResumeProbe } from "./resume";

export function supervisor(
  exchange: Exchange,
  now = () => performance.now(),
  probe?: ResumeProbe,
) {
  let grant: Grant = { token: "", state: "locked" };
  let last: Intent = "stop",
    sent = -Infinity,
    deadline = -Infinity;
  let generation = 0;
  let transitionUntil = 0;
  let pending = false,
    closed = false,
    interrupted = false;
  let failed = false;
  function send(intent: Intent, time: number) {
    const id = ++generation;
    const prior = sent;
    probe?.send(time, prior);
    sent = time;
    last = intent;
    pending = true;
    if (intent === "stop") grant = { token: grant.token, state: "locked" };
    void exchange({ token: grant.token, intent })
      .then((next) => {
        if (id !== generation) {
          // An already discarded physical reply has no token to revoke.
          if (next.token) void exchange({ token: next.token, intent: "stop" }).catch(() => {});
          return;
        }
        failed = false;
        grant = next;
        deadline = (next.state === "moving" ? prior : time) + leaseMs;
        const received = now();
        probe?.reply(received, time);
        if (!interrupted && next.state === "moving" && received >= deadline)
          probe?.expire(received, prior, time, true, true);
        if (next.state === "locked" || received >= deadline) interrupted = true;
      })
      .catch(() => {
        if (id !== generation) return;
        failed = true;
        grant = { token: "", state: "locked" };
        interrupted = true;
      })
      .finally(() => {
        if (id === generation) pending = false;
      });
  }
  return {
    get diagnostic() {
      if (failed) return "błąd łącza z serwerem";
      if (!grant.token) return "brak odpowiedzi serwera";
      if (now() >= deadline) return "wygasła zgoda serwera";
      if (grant.state === "locked") return "blokada serwera";
      return "oczekiwanie na stan neutralny";
    },
    get permitted() {
      return (
        !closed && !interrupted && grant.state === "moving" && now() < deadline
      );
    },
    waitForNeutral() {
      // The first operator input can arrive between sending neutral and its
      // acknowledgement. Do not send MOVE from a promise or remember its body.
      if (closed || failed || last !== "neutral") return false;
      const time = now();
      if (pending) return time - sent < leaseMs;
      if (grant.state === "ready" && time < deadline) interrupted = false;
      return false;
    },
    changeDirection() {
      const time = now();
      if (closed || failed || (transitionUntil
        ? time >= transitionUntil
        : interrupted || time >= deadline)) return "expired";
      if (!transitionUntil) {
        this.tick("stop");
        transitionUntil = time + leaseMs;
      } else if (!pending && grant.state === "ready" && time < deadline) {
        interrupted = false;
        transitionUntil = 0;
        return "ready";
      } else {
        this.tick("neutral", true);
      }
      return "waiting";
    },
    tick(intent: Intent, transitioning = false) {
      if (!transitioning) transitionUntil = 0;
      if (closed) return { ready: false, moving: false };
      const time = now();
      if (intent === "move" && !interrupted && time >= deadline)
        probe?.expire(time, deadline - leaseMs, sent, pending, false);
      // A hung exchange must neither block STOP nor own the next session.
      if (pending && time - sent >= leaseMs) {
        ++generation;
        pending = false;
        interrupted = true;
        grant = { token: "", state: "locked" };
      }
      if (time >= deadline || intent === "stop") interrupted = true;
      if (intent === "neutral" && grant.state === "ready" && time < deadline)
        interrupted = false;
      const wanted =
        interrupted && (intent === "move" || intent === "hold")
          ? "stop"
          : intent;
      if (wanted === "stop" && last !== "stop") {
        // Revoke the current token even if MOVE is still in flight.
        send("stop", time);
      } else if (!pending && (time - sent >= 75 || wanted !== last))
        send(wanted, time);
      return {
        ready: !interrupted && grant.state !== "locked",
        moving: !interrupted && grant.state === "moving" && intent === "move",
      };
    },
    close() {
      if (closed) return;
      closed = true;
      ++generation;
      if (grant.token)
        void exchange({ token: grant.token, intent: "stop" }).catch(() => {});
    },
  };
}

export function superviseFrame(
  sim: Simulator,
  monitor?: ReturnType<typeof supervisor>,
) {
  const { guard } = sim;
  let status = sim.moving ? "Ruch wirtualny" : guard.status;
  if (!monitor) return { permitted: false, status };
  if (sim.transition) {
    // The pilot must finish STOP and accept a new neutral sample. No wheel
    // command is queued here. Read the actual direction again next frame.
    const result = monitor.changeDirection();
    if (result === "ready") sim.transition = false;
    if (result !== "expired") return { permitted: false, status: "STOP · zmiana kierunku" };
    sim.pause("zmiana kierunku · puść spusty i wycentruj drążki");
    status = guard.status;
  }
  if (sim.continuousSteering && sim.ready && monitor.waitForNeutral())
    return { permitted: false, status: "Czekam na nadzór serwera" };
  const intent = guard.neutral
    ? "neutral"
    : sim.ready
      ? sim.requested
        ? "move"
        : "hold"
      : "stop";
  const ack = monitor.tick(intent);
  if (!ack.ready && sim.ready) {
    sim.pause("brak zgody serwera");
    status = guard.status;
  } else if (!ack.ready && guard.neutral) status = "Czekam na nadzór serwera";
  return { permitted: ack.moving, status };
}
