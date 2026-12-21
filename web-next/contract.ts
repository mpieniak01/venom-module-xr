import type { Robot, Simulator } from "./controls";
import { formatLoona, loonaExchange } from "./loona-fixture";
import { formatRider, riderFixture } from "./rider-fixture";

type Display = { ok: boolean; request: string; response: string };
type Submission = {
  kind: "move" | "stop" | "pose";
  request: { path: "/movements" | "/pose" | "/stop" | "/control"; body?: object };
  response: object;
};

export type Projection =
  | { robot: "sim"; kind: "idle"; display?: undefined }
  | ({ robot: Exclude<Robot, "sim">; display: Display } & (
      | { kind: "idle" }
      | { kind: "blocked"; reason: string }
      | Submission
    ));

// One snapshot of the gated simulator, never an instruction to dispatch or renew.
export function projectCommand(sim: Simulator): Projection {
  const { robot, moving, speed, spin, pitch, headActive } = sim;
  if (robot === "sim") return { robot, kind: "idle" };
  const neutral = sim.guard.neutral;
  const blocked = (reason: string): Projection => ({
    robot, kind: "blocked", reason,
    display: { ok: false, request: "Blokada XR", response: reason },
  });
  if (moving && (!sim.ready || !sim.requested || neutral || headActive))
    return blocked("Niespójne dane sterowania");
  if (neutral && !headActive)
    return { robot, kind: "idle", display: { ok: true, request: "Postój", response: "Bez żądania" } };
  if (neutral && robot !== "loona") return blocked("Ten profil nie steruje głową");

  const input = { speed, spin, pitch, moving, stop: !moving && !neutral };
  if (robot === "loona") {
    const sample = loonaExchange(input);
    if (!sample.ok) return blocked(sample.reason);
    const { request, response } = sample;
    return {
      robot, request, response, display: formatLoona(input, sample),
      kind: request.path === "/stop" ? "stop" : request.path === "/pose" ? "pose" : "move",
    };
  }
  if (robot !== "rider") return blocked("Nieznany profil");
  const sample = riderFixture(input);
  if ("error" in sample) return blocked(sample.error);
  if ("idle" in sample) return { robot, kind: "idle", display: formatRider(input, sample) };
  return {
    robot, kind: sample.body.action,
    request: { path: "/control", body: sample.body },
    response: sample.data, display: formatRider(input, sample),
  };
}
