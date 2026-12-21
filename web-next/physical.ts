import { stick, type Hands, type Simulator } from "./controls";
import { leaseMs, type Exchange, type Grant } from "./watchdog";

const labels = {
  pl: {
    expired: "sesja lub obraz wygasły", notReady: "sprawdź obraz, pilota i baterię",
    occupied: "pilot zajęty", sdk: "niezgodna wersja SDK",
    neutral: "czekam na zatrzymanie", release: "puść gaz i wycentruj drążki",
    title: "Loona · napęd fizyczny", pc: "Steruj Looną z PC", vr: "Steruj Looną w VR",
    hint: "„Steruj Looną” włącza sterowanie kołami i głową. Symulacja nie wysyła poleceń do robota.",
    map: "Prawy spust gaz · lewy hamulec · lewy drążek jazda i łuki · prawy ↔ obrót · ↕ kamera także w ruchu · klik centruje",
    lowBattery: "STOP · bateria Loony poniżej 20%",
    noPeer: "Brak sesji kamery", busy: "STOP · sprawdź rezerwację pilota",
    wait: "Czekam na obraz Loony", waitPilot: "Czekam na pilota",
    throttle: "Zadana prędkość", driving: "Pilot przyjął ruch",
    error: "STOP · błędna odpowiedź pilota", rejected: "STOP · pilot odrzucił polecenie",
    unavailable: "STOP · pilot niedostępny", timeout: "STOP · pilot nie odpowiedział na czas",
    noStop: "STOP niepotwierdzony · sprawdź robota", retry: "X · wyjdź i uruchom ponownie",
  },
  en: {
    expired: "session or video expired", notReady: "check video, pilot and battery",
    occupied: "pilot busy", sdk: "incompatible SDK",
    neutral: "waiting for standstill", release: "release throttle and center sticks",
    title: "Loona · live drive", pc: "Drive Loona from PC", vr: "Drive Loona in VR",
    hint: "Drive Loona enables the wheels and head. Simulation keeps the robot stationary.",
    map: "Right trigger throttle · left brake · left stick drive and steer · right ↔ pivot · ↕ tilt even while moving · click to center",
    lowBattery: "STOP · Loona battery below 20%",
    noPeer: "Missing camera session", busy: "STOP · check pilot reservation",
    wait: "Waiting for video", waitPilot: "Waiting for pilot",
    throttle: "Requested speed", driving: "Pilot accepted motion",
    error: "STOP · invalid pilot response", rejected: "STOP · pilot rejected command",
    unavailable: "STOP · pilot unavailable", timeout: "STOP · pilot timed out",
    noStop: "STOP unconfirmed · check robot", retry: "X · exit and restart",
  },
  de: {
    expired: "Sitzung oder Bild abgelaufen", notReady: "Video, Pilot und Akku prüfen",
    occupied: "Pilot belegt", sdk: "SDK inkompatibel",
    neutral: "warte auf Stopp", release: "Gas loslassen, Sticks zentrieren",
    title: "Loona · realer Antrieb", pc: "Loona am PC steuern", vr: "Loona in VR steuern",
    hint: "Loona steuern aktiviert Räder und Kopf. In der Simulation bleibt der Roboter stehen.",
    map: "Rechter Trigger Gas · links Bremse · linker Stick fahren und lenken · rechts ↔ drehen · ↕ Kamera auch in Fahrt · Klick zentriert",
    lowBattery: "STOP · Loona-Akku unter 20 %",
    noPeer: "Keine Kamerasitzung", busy: "STOP · Reservierung prüfen",
    wait: "Warte auf Kamerabild", waitPilot: "Warte auf Pilot",
    throttle: "Sollgeschwindigkeit", driving: "Fahrbefehl angenommen",
    error: "STOP · ungültige Pilotantwort", rejected: "STOP · Befehl abgelehnt",
    unavailable: "STOP · Pilot nicht erreichbar", timeout: "STOP · Zeitüberschreitung",
    noStop: "STOP unbestätigt · Roboter prüfen", retry: "X · beenden und neu starten",
  },
};
export function driveLabels(lang: string) {
  const key = lang.slice(0, 2);
  return labels[key === "de" || key === "en" ? key : "pl"];
}
export function physicalPilot(media: string, directSight = false) {
  const text = driveLabels(document.documentElement.lang);
  let epoch = 0, accepted = 0, totalAccepted = 0, recoverUntil = 0;
  let headPosition = 400;
  let inFlight: Promise<Response> | undefined;
  let frame = 0, speed = 0, steer = 0, direction = "", fault = "", active = false;
  // Keep the command that actually left the client apart from transient
  // stick positions sampled while a neutral response is still in flight.
  let sentDirection = "";
  let head: number | undefined, centered = false;
  let stopping: Promise<Grant> | undefined;
  const locked: Grant = { token: "", state: "locked" };
  const post = (path: string, body?: object) => fetch("/api/loona/v1/" + path, {
    method: "POST", cache: "no-store", mode: "same-origin", redirect: "error",
    ...(body ? {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body), signal: AbortSignal.timeout(320),
    } : { keepalive: true }),
  });
  function stop() {
    sentDirection = direction = "";
    speed = accepted = steer = 0;
    if (!active) return stopping ?? Promise.resolve(locked);
    active = false;
    ++epoch;
    recoverUntil = 0;
    // Dispatch STOP immediately, but drain the revoked request before rearming.
    const request = inFlight;
    stopping = post("stop").then(async (response) => {
      if (!response.ok) fault = text.noStop;
      await request?.catch(() => { fault ||= text.unavailable; });
      recoverUntil = performance.now() + leaseMs;
      return locked;
    }).catch(() => { fault = text.noStop; return locked; })
      .finally(() => { stopping = undefined; });
    return stopping;
  }
  function rejection(detail: unknown, fallback: string) {
    if (detail === "TELEOP_NOT_RESERVED") return text.busy + " · HTTP 409";
    if (detail === "TELEOP_LOW_BATTERY") return text.lowBattery;
    const reasons = new Map([
      ["TELEOP_EXPIRED", text.expired], ["TELEOP_NOT_READY", text.notReady],
      ["TELEOP_BUSY", text.occupied], ["TELEOP_INCOMPATIBLE_SDK", text.sdk],
      ["TELEOP_NEUTRAL", text.neutral], ["TELEOP_RELEASE", text.release],
    ]);
    const reason = typeof detail === "string" && reasons.get(detail);
    if (reason) return "STOP · " + reason + " · HTTP 409";
    return typeof detail === "string" && /^TELEOP_[A-Z_]{1,24}$/.test(detail)
      ? fallback + " · " + detail : fallback;
  }
  const exchange: Exchange = async ({ token, intent }) => {
    if (intent === "stop" || fault) return stop();
    if (stopping) return stopping;
    active = true;
    const generation = epoch;
    if (intent === "move") sentDirection = direction;
    const requested = speed;
    const requestedHead = !token ? undefined : intent === "move" ? headPosition : head;
    try {
      inFlight = post("teleop", {
        ...(directSight ? { observation: "direct" } : {}),
        media, token, frame, intent, operator_ready: true, head: requestedHead,
        ...(intent === "move" ? { direction, speed, ...(steer ? { steer } : {}) } : {}),
      });
      const result = await inFlight;
      if (generation !== epoch) return locked;
      if (!result.ok) {
        const reason = result.status === 409 ? text.rejected : text.unavailable;
        const message = reason + " · HTTP " + result.status;
        // STOP may still be completing in the SDK. Only a new, empty neutral
        // sample is repeatable. Never retry a movement or reuse a revoked token.
        if (result.status === 409 && !token && intent === "neutral" && recoverUntil) {
          const info = await result.json().catch(() => null);
          if (generation !== epoch) return locked;
          if (info?.detail === "TELEOP_NEUTRAL" && performance.now() < recoverUntil) return locked;
          fault = rejection(info?.detail, message);
          return stop();
        }
        fault = message;
        const stopped = stop();
        if (result.status === 409) {
          const info = await result.json().catch(() => null);
          if (fault === message) fault = rejection(info?.detail, message);
        }
        return stopped;
      }
      const grant: Grant & { head_pending?: boolean } = await result.json();
      if (generation !== epoch) return locked;
      recoverUntil = 0;
      const expected = intent === "move" ? "moving" : intent === "hold" ? "held" : "ready";
      if (!grant.token || grant.state !== expected) throw Error();
      if (!grant.head_pending && requestedHead !== undefined && head === requestedHead) head = undefined;
      accepted = active && intent === "move" ? requested : 0;
      if (accepted > 0) totalAccepted++;
      return grant;
    } catch (error) {
      if (generation !== epoch) return locked;
      fault ||= error instanceof Error && error.name === "TimeoutError"
        ? text.timeout : error instanceof TypeError ? text.unavailable : text.error;
      return stop();
    }
  };
  return {
    text, exchange, stop,
    get headPosition() { return headPosition; },
    get speed() { return speed; },
    get direction() { return direction; },
    get movementSent() { return !!sentDirection; },
    get steer() { return steer; },
    get accepted() { return accepted; },
    get totalAccepted() { return totalAccepted; },
    get error() { return fault; },
    sample(sim: Simulator, hands: Hands, delivered?: number) {
      // Report the last real decoded frame, never invent a frame during a dropout.
      frame = delivered ?? (directSight ? frame : 0);
      const { left, right } = hands;
      const [horizontal, drive] = stick(left);
      const turn = stick(right)[0];
      const next = !sim.requested ? "" : drive ? (drive > 0 ? "forward" : "backward") : (turn > 0 ? "right" : "left");
      if (!left || !right) {
        sim.pause(!left && !right ? "brak obu Touch" : !left ? "brak lewego Touch" : "brak prawego Touch");
      } else if (fault || ![left.axes[2], left.axes[3], right.axes[2], right.axes[3]]
          .every(v => Number.isFinite(v) && Math.abs(v) <= 1)) {
        sim.pause("brak danych sterowania");
      } else if (sim.ready || sim.guard.neutral) {
        if (!sim.headActive) centered = true;
        else if (!centered) sim.pause("wycentruj prawy drążek");
        else head = headPosition = Math.round(400 + sim.pitch * (sim.pitch > 0 ? 5 : 100 / 30));
      }
      if (!sim.guard.neutral && !sim.ready) {
        centered = false;
        head = undefined;
        // A held tilt during disarm must not accumulate into the next input.
        sim.pitch = (headPosition - 400) / (headPosition > 400 ? 5 : 100 / 30);
      }
      // A running Loona command cannot turn into HOLD or NEUTRAL either.
      // Releasing only the throttle must follow the same STOP handshake as
      // switching from drive to pivot. A brake or fault still disarms instead.
      if ((sim.ready || sim.guard.neutral) && sentDirection && next !== sentDirection)
        sim.transition = true;
      if (sim.transition) {
        sim.requested = sim.moving = false;
        sim.speed = sim.spin = 0;
      }
      direction = sim.requested ? next : "";
      steer = direction && drive ? Math.round(100 * horizontal) : 0;
      speed = direction ? Math.max(1, Math.round(40 * right!.buttons[0].value * Math.abs(drive || turn))) : 0;
    },
  };
}
