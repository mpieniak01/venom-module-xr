import { stick, type Hands, type Simulator } from "./controls";
import type { Exchange, Grant } from "./watchdog";

const labels = {
  pl: {
    title: "Loona · napęd fizyczny", pc: "Steruj Looną z PC", vr: "Steruj Looną w VR",
    hint: "„Steruj Looną” włącza sterowanie kołami i głową. Symulacja nie wysyła poleceń do robota.",
    map: "Prawy spust gaz · lewy hamulec · lewy drążek jazda i łuki · prawy obrót i kamera na postoju",
    lowBattery: "STOP · bateria Loony poniżej 20%",
    noPeer: "Brak sesji kamery", busy: "STOP · sprawdź rezerwację pilota",
    wait: "Czekam na obraz Loony", waitPilot: "Czekam na pilota",
    throttle: "Zadana prędkość", driving: "Pilot przyjął ruch",
    error: "STOP · błędna odpowiedź pilota", rejected: "STOP · pilot odrzucił polecenie",
    unavailable: "STOP · pilot niedostępny", timeout: "STOP · pilot nie odpowiedział na czas",
    noStop: "STOP niepotwierdzony · sprawdź robota", retry: "X · wyjdź i uruchom ponownie",
  },
  en: {
    title: "Loona · live drive", pc: "Drive Loona from PC", vr: "Drive Loona in VR",
    hint: "Drive Loona enables the wheels and head. Simulation keeps the robot stationary.",
    map: "Right trigger throttle · left brake · left stick drive and steer · right turn and head at rest",
    lowBattery: "STOP · Loona battery below 20%",
    noPeer: "Missing camera session", busy: "STOP · check pilot reservation",
    wait: "Waiting for video", waitPilot: "Waiting for pilot",
    throttle: "Requested speed", driving: "Pilot accepted motion",
    error: "STOP · invalid pilot response", rejected: "STOP · pilot rejected command",
    unavailable: "STOP · pilot unavailable", timeout: "STOP · pilot timed out",
    noStop: "STOP unconfirmed · check robot", retry: "X · exit and restart",
  },
  de: {
    title: "Loona · realer Antrieb", pc: "Loona am PC steuern", vr: "Loona in VR steuern",
    hint: "Loona steuern aktiviert Räder und Kopf. In der Simulation bleibt der Roboter stehen.",
    map: "Rechter Trigger Gas · links Bremse · linker Stick fahren und lenken · rechts drehen und Kopf im Stand",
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
export function physicalPilot(media: string) {
  const text = driveLabels(document.documentElement.lang);
  let started = 0, accepted = 0;
  let frame = 0, speed = 0, steer = 0, direction = "", fault = "", active = false;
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
    centered = false;
    direction = "";
    speed = accepted = steer = 0;
    head = undefined;
    if (!active) return stopping ?? Promise.resolve(locked);
    active = false;
    stopping = post("stop").then((response) => {
      if (!response.ok) fault = text.noStop;
      return locked;
    }).catch(() => { fault = text.noStop; return locked; });
    return stopping;
  }
  const exchange: Exchange = async ({ token, intent }) => {
    if (intent === "stop" || fault) return stop();
    active = true;
    const requested = speed;
    const requestedHead = token && intent === "neutral" ? head : undefined;
    try {
      const result = await post("teleop", {
        media, token, frame, intent, operator_ready: true,
        ...(intent === "move" ? { direction, speed, ...(steer ? { steer } : {}) } : { head: requestedHead }),
      });
      if (!result.ok) {
        const reason = result.status === 409 ? text.rejected : text.unavailable;
        const message = reason + " · HTTP " + result.status;
        fault ||= message;
        const stopped = stop();
        if (result.status === 409) {
          const info = await result.json().catch(() => null);
          if (fault === message) {
            if (info?.detail === "TELEOP_NOT_RESERVED") fault = text.busy + " · HTTP 409";
            if (info?.detail === "TELEOP_LOW_BATTERY") fault = text.lowBattery;
          }
        }
        return stopped;
      }
      const grant: Grant & { head_pending?: boolean } = await result.json();
      const expected = intent === "move" ? "moving" : intent === "hold" ? "held" : "ready";
      if (!grant.token || grant.state !== expected) throw Error();
      if (!grant.head_pending && requestedHead !== undefined && head === requestedHead) head = undefined;
      accepted = active && intent === "move" ? requested : 0;
      return grant;
    } catch (error) {
      fault ||= error instanceof Error && error.name === "TimeoutError"
        ? text.timeout : error instanceof TypeError ? text.unavailable : text.error;
      return stop();
    }
  };
  return {
    text, exchange, stop,
    get speed() { return speed; },
    get direction() { return direction; },
    get steer() { return steer; },
    get accepted() { return accepted; },
    get error() { return fault; },
    sample(sim: Simulator, hands: Hands, delivered?: number) {
      frame = delivered ?? 0;
      const { left, right } = hands;
      const [horizontal, drive] = stick(left);
      const turn = stick(right)[0];
      const next = !sim.requested ? "" : drive ? (drive > 0 ? "forward" : "backward") : (turn > 0 ? "right" : "left");
      // Keep short tilt or centering inputs across frames between pilot updates.
      if (!sim.guard.neutral) head = undefined;
      if (next && !direction) started = performance.now();
      if (direction && performance.now() - started >= 1800) {
        sim.pause("limit jazdy · puść gaz");
      } else if (!left || !right) {
        sim.pause(!left && !right ? "brak obu Touch" : !left ? "brak lewego Touch" : "brak prawego Touch");
      } else if (fault || ![left.axes[2], left.axes[3], right.axes[2], right.axes[3]]
          .every(v => Number.isFinite(v) && Math.abs(v) <= 1)) {
        sim.pause("brak danych sterowania");
      } else if (direction && next !== direction && (sim.ready || sim.guard.neutral)) {
        sim.pause("puść gaz i wycentruj drążki");
      } else if (sim.guard.neutral) {
        if (!sim.headActive) centered = true;
        else if (!centered) sim.pause("wycentruj prawy drążek");
        else head = Math.round(400 + sim.pitch * (sim.pitch > 0 ? 5 : 100 / 30));
      }
      if (!sim.guard.neutral && !sim.ready) {
        centered = false;
        sim.pitch = 0;
      }
      direction = sim.requested ? next : "";
      steer = direction && drive ? Math.round(100 * horizontal) : 0;
      if (direction) sim.pitch = 0; // SDK wheel frames use the neutral camera pose.
      speed = direction ? Math.max(1, Math.round(40 * right!.buttons[0].value * Math.abs(drive || turn))) : 0;
    },
  };
}
