// Local snapshots of the Rider panel's manual intents, without a transport,
// session, clock or permission to operate a device. See docs/rider-contract.md.
type Input = {
  speed: number;
  spin: number;
  pitch: number;
  moving: boolean;
  stop: boolean;
};

type Intent =
  | { action: "stop" }
  | ({
      action: "move";
      device_settings: true;
      mode: "hold";
      analog: { vx: number; yaw: number };
    } & (
      | { direction: "forward" | "backward" }
      | { direction: "left" | "right"; turn_mode: "in_place" }
    ));

function accept(body: Intent) {
  return {
    body,
    data: {
      confirmed: true,
      pending: false,
      ack: {
        action: body.action,
        accepted: true,
        status: "executed",
        reason: "fixture_accepted",
        physical_completion: "not_applicable",
      },
    },
  };
}

type Sample = ReturnType<typeof accept> | { error: string } | { idle: true };

export function riderFixture(input: Input, inPlaceVersion = 1): Sample {
  if (input.stop === true) return accept({ action: "stop" });
  const { speed, spin, pitch, moving } = input;
  if (
    input.stop !== false ||
    typeof moving !== "boolean" ||
    ![speed, spin].every((v) => Number.isFinite(v) && Math.abs(v) <= 1)
  )
    return { error: "Nieprawidłowe dane ruchu" };
  if (pitch !== 0) return { error: "Ten profil nie steruje głową" };
  if (!moving) return { idle: true };
  if (!speed && !spin) return { error: "Brak kierunku ruchu" };
  const hold = { action: "move", mode: "hold", device_settings: true, analog: { vx: speed, yaw: spin } } as const;
  if (speed)
    return accept({ ...hold, direction: speed > 0 ? "forward" : "backward" });
  if (inPlaceVersion !== 1) return { error: "in_place_turn_unsupported" };
  return accept({
    ...hold,
    direction: spin > 0 ? "right" : "left",
    turn_mode: "in_place",
  });
}

export function previewRider(input: Input) {
  return formatRider(input, riderFixture(input));
}

export function formatRider(_input: Input, sample: Sample): {
  ok: boolean;
  request: string;
  response: string;
} {
  if ("error" in sample)
    return { ok: false, request: "Blokada XR", response: sample.error };
  if ("idle" in sample)
    return { ok: true, request: "Postój", response: "Bez żądania" };
  const { body, data } = sample;
  const action =
    body.action === "stop"
      ? "stop"
      : [
          body.action,
          body.mode,
          body.direction,
          "turn_mode" in body ? body.turn_mode : "",
          `${Math.round(body.analog.vx * 100)}% / ${Math.round(body.analog.yaw * 100)}%`,
        ]
          .join(" ")
          .trim();
  return {
    ok:
      data.confirmed &&
      !data.pending &&
      data.ack.accepted &&
      data.ack.action === body.action &&
      data.ack.status === "executed",
    request: "/control · " + action,
    response: "ACK demo · " + data.ack.status + " · bez sprzętu",
  };
}
