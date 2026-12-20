import type {
  LoonaDirection,
  LoonaOperation,
  LoonaPoseAxis,
  LoonaRange,
} from "@/optional-modules/venom-module-loona/lib/loona-api";

type Input = {
  speed: number;
  spin: number;
  pitch: number;
  moving: boolean;
  stop: boolean;
};

const actions: Record<LoonaDirection, string> = {
  forward: "forward-stop",
  backward: "backward-stop",
  left: "opposite-turn-stop",
  right: "turn-stop",
};
const head: LoonaRange & { home: number } = { min: 100, home: 400, max: 1300 };

type Request =
  | { path: "/stop"; body?: never }
  | {
      path: "/pose";
      body: {
        axis: Extract<LoonaPoseAxis, "head">;
        position: number;
        operator_ready: true;
      };
    }
  | {
      path: "/movements";
      body: { direction: LoonaDirection; operator_ready: true; movement_token: string };
    };

// An immutable example of a submission, not an operation queue or transport.
function accepted(request: Request) {
  const action =
    request.path === "/movements"
      ? actions[request.body.direction]
      : request.path.slice(1);
  const operation: LoonaOperation = {
    id: "00000000-0000-4000-8000-000000000001",
    action,
    state: "queued",
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    detail: null,
  };
  return { ok: true as const, request, response: { status: 202, operation } };
}

export function loonaExchange({ speed, spin, pitch, moving, stop }: Input) {
  if (stop) return accepted({ path: "/stop" });
  if (
    ![speed, spin, pitch].every(Number.isFinite) ||
    Math.abs(speed) > 1 ||
    Math.abs(spin) > 1 ||
    Math.abs(pitch) > 30
  )
    return { ok: false as const, reason: "Wejście poza zakresem" };
  if (!moving) {
    // Piecewise example scale for the virtual head, not a physical calibration.
    const span = pitch < 0 ? head.home - head.min : head.max - head.home;
    const position = Math.round(head.home + (span * pitch) / 30);
    return accepted({
      path: "/pose",
      body: { axis: "head", position, operator_ready: true },
    });
  }
  if (speed && spin)
    return {
      ok: false as const,
      reason: "Brak jednoczesnej jazdy i skrętu w API",
    };
  if (!speed && !spin)
    return { ok: false as const, reason: "Brak kierunku ruchu" };
  const direction: LoonaDirection = speed
    ? speed > 0
      ? "forward"
      : "backward"
    : spin > 0
      ? "right"
      : "left";
  return accepted({
    path: "/movements",
    body: { direction, operator_ready: true, movement_token: "00000000-0000-4000-8000-000000000000" },
  });
}

export function previewLoona(input: Input) {
  return formatLoona(input, loonaExchange(input));
}

export function formatLoona(input: Input, result: ReturnType<typeof loonaExchange>) {
  if (!result.ok)
    return { ok: false, request: "Brak żądania", response: result.reason };
  const { request, response } = result;
  const detail =
    request.path === "/movements"
      ? request.body.direction
      : request.path === "/pose"
        ? "head " + request.body.position
        : "";
  const note =
    request.path === "/movements"
      ? input.spin
        ? " · skręt, obrót w miejscu niepewny"
        : " · ruch impulsowy"
      : "";
  return {
    ok: true,
    request: "POST " + request.path + (detail ? " · " + detail : ""),
    response: response.status + " · " + response.operation.state + note,
  };
}
