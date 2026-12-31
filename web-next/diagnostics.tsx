import { useEffect, useState } from "react";
import { liveErrors } from "./rider-live";

const riderState = {
  preview: "Podgląd", arming: "Włączanie jazdy", armed: "Jazda włączona",
  stopped: "Pi potwierdził STOP", closed: "Sesja zakończona", error: "Błąd sesji",
};

import { trialLabel, type TrialReport } from "./trial";
import { trainingNames, type TouchReport } from "./telemetry";
function TouchDetails({
  touch: t,
  active,
  emulated,
}: {
  touch: TouchReport;
  active: boolean;
  emulated: boolean;
}) {
  return (
    <div
      data-touch-report=""
      style={{ fontVariantNumeric: "tabular-nums", marginTop: 10 }}
    >
      <strong
        style={{ color: t.status.startsWith("STOP") ? "#ffbb90" : "#7bead1" }}
      >
        {active ? "Na żywo" : "Ostatni zapis"} · {t.status}
      </strong>
      <div>
        Ostatnie naciśnięcia ·{" "}
        {t.history
          .map(
            ([ms, i]) =>
              (ms / 1000).toFixed(1) +
              " s " +
              [
                active ? "L hamulec" : "L spust",
                "L chwyt",
                "L klik",
                "X",
                "Y",
                active ? "P przyspieszenie" : "P spust",
                "P chwyt",
                "P klik",
                "A",
                "B",
              ][i],
          )
          .join(" · ") || "—"}
      </div>
      <div>Ostatnia blokada · {t.lastStop || "—"}</div>
      <div>Oba drążki poza martwą strefą · {t.dual} klatek XR</div>
      {(["left", "right"] as const).map((side) => {
        const p = t[side],
          left = side === "left";
        return (
          <section
            key={side}
            style={{
              padding: 10,
              border: "1px solid #33536b",
              borderRadius: 10,
              marginTop: 6,
              background: "#0b2031",
            }}
          >
            <strong style={{ color: left ? "#64f6cf" : "#88c6ff" }}>
              {left ? "Lewy" : "Prawy"} {emulated ? "pad wirtualny" : "Touch"} ·{" "}
              {p.tracked ? (emulated ? "wykryty" : "śledzony") : "brak sygnału"}
            </strong>
            <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
              <div
                style={{
                  width: 64,
                  height: 64,
                  position: "relative",
                  borderRadius: "50%",
                  border: "1px solid #7396ac",
                  background:
                    "linear-gradient(90deg,transparent 49%,#375368 50%,transparent 51%),linear-gradient(transparent 49%,#375368 50%,transparent 51%)",
                }}
              >
                {p.tracked && (
                  <span
                    style={{
                      position: "absolute",
                      left: 50 + p.values[0] * 0.43 + "%",
                      top: 50 + p.values[1] * 0.43 + "%",
                      transform: "translate(-50%,-50%)",
                      background: "#64f6cf",
                      width: 10,
                      height: 10,
                      borderRadius: "50%",
                    }}
                  />
                )}
              </div>
              <div style={{ flex: 1 }}>
                {[
                  "Oś X",
                  "Oś Y",
                  !active ? "Spust" : left ? "Hamulec" : "Przyspieszenie",
                  "Chwyt",
                ].map((label, i) => (
                  <div key={label}>
                    {label} · {p.tracked ? p.values[i] + "%" : "—"} · maks.{" "}
                    {p.peaks[i]}%
                  </div>
                ))}
              </div>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
              {[
                !active ? "Spust" : left ? "Hamulec" : "Przyspieszenie",
                "Chwyt",
                "Klik",
                left ? "X" : "A",
                left ? "Y" : "B",
              ].map((name, i) => (
                <span
                  key={name}
                  style={{
                    borderRadius: 5,
                    padding: "2px 6px",
                    background: active && p.tracked && (p.mask & (1 << i)) ? "#127356" : "#223b50",
                  }}
                >
                  {name} ×{p.presses[i]}
                </span>
              ))}
            </div>
            <div>
              Utraty śledzenia · {p.losses} · Powroty · {p.returns}
            </div>
          </section>
        );
      })}
    </div>
  );
}
const powerLabels = {
  standby: "Gogle uśpione · wybudź przyciskiem zasilania",
  unmounted: "Gogle wybudzone · brak wykrycia założenia",
  mounted: "Quest wykrył założenie gogli",
  browser: "Meta Quest Browser na pierwszym planie",
  link: "Quest Link na pierwszym planie",
  override: "Aktywny test czujnika · brak potwierdzenia założenia",
  unavailable: "Brak łączności USB z Questem",
  unknown: "Nieznany stan gogli",
};
const trackingLabels = {
  link_prompt: "Okno Quest Link zasłania skaner. Zamknij je w goglach.",
  static: "Quest czeka na ruch. Unieś gogle i przesuń je powoli w bok.",
  dark: "Quest zgłasza zbyt ciemny obraz. Doświetl pokój i odsłoń kamery.",
  rotation: "Tylko obrót. Rozejrzyj się powoli, aby ustalić pozycję.",
  position: "Pozycja 3D dostępna",
  scanner: "Skaner aktywny · pozycja 3D dostępna",
};
const transferLabels = {
  waiting: "Oczekiwanie na zapis w goglach",
  received: "Mapa odebrana w Vision · do weryfikacji",
  retry: "Sprawdź połączenie USB i Vision. Ponawiam odbiór.",
  invalid: "Nie można potwierdzić zgodności plików. Ponów zapis.",
};
type Source = {
  tracking?: keyof typeof trackingLabels;
  transfer?: keyof typeof transferLabels;
  usb?: keyof typeof powerLabels;
  usbReceived?: string;
  attempt?: { received: string; stage: string; error: string; rider?: boolean; focus?: boolean; visible?: boolean };
  session?: {
    touch?: TouchReport;
    trial?: TrialReport;
    resume?: import("./resume").ResumeReport;
    riderVideo?: { decoded: number; ticks: number; shown: number };
    riderHolds?: number;
    loona?: { speed: number; moves: number };
    usbKeys?: true;
    riderAck?: import("./rider-live").RiderReport;
    training?: import("./telemetry").TrainingStats;
    received: string;
    event: string;
    signal?: number;
    frames: number;
    jointSamples: number;
    dualStickSamples: number;
    width: number;
    height: number;
    left: boolean;
    right: boolean;
    video: boolean;
    stop: boolean;
  };
};
type Report = Record<"emulator" | "quest" | "other", Source>;
export type ReadAction = () => Promise<Report>;
const stamp = (date: string) => new Date(date).toLocaleString("pl-PL");
function attemptLabel(stage: string) {
  switch (stage) {
    case "ready":
    case "rider-visible":
    case "rider-hidden": return "Okno przeglądarki";
    case "unsupported": return "Tryb VR niedostępny";
    case "rejected": return "Odmowa wejścia do VR";
    case "failed": return "Błąd uruchamiania VR";
    case "ended": return "Wyjście z VR";
    case "frame": return "Pierwsza klatka VR";
    case "cancel": return "Anulowano wejście do VR";
    case "outside": return "Kliknięcie poza przyciskiem VR";
    case "camera": return "Otwarcie kamery";
    default: return "Oczekiwanie na VR";
  }
}

function Card({ name, data, source, now }: {
  name: string; data: Source; source: keyof Report; now: number;
}) {
  const { session: s, attempt: a } = data;
  const usbAge = data.usbReceived ? now - Date.parse(data.usbReceived) : Infinity;
  const usb = usbAge >= 0 && usbAge < 8000 ? data.usb : undefined;
  const waiting = a && (!s || a.received > s.received) &&
    !["ended", "frame"].includes(a.stage);
  const age = s ? now - Date.parse(s.received) : Infinity;
  const recent = age >= 0 && age < (s?.touch ? 3000 : 12000);
  const active = recent && s?.event === "sample" && usb !== "standby" && usb !== "link" &&
    !(a?.stage === "ended" && a.received > s.received);
  const emulated = source === "emulator";
  const input = s?.usbKeys ? "VR · klawiatura USB"
    : emulated ? (s?.trial?.auto ? "Automat · wirtualne pady" : "Emulator · wirtualne pady")
    : source === "quest" ? "VR · kontrolery Touch" : "Sesja WebXR";
  const target = s?.riderAck ? "Rider-Pi · napęd fizyczny"
    : s?.loona ? "Loona · napęd fizyczny"
    : s?.training || s?.riderHolds !== undefined ? "Symulacja"
    : "Tryb napędu nieoznaczony";
  const state = usb === "link" ? "WebXR nieaktywne" : waiting && !active ? "Brak nowej sesji" : !s
    ? "Brak sesji"
    : s.event === "end"
      ? "Zakończona"
      : s.event === "hidden" || s.event === "pagehide"
        ? "Ukryta"
        : !recent
          ? "Brak nowych próbek"
          : active
            ? "Aktywna"
            : "Oczekiwanie";
  const flags = (l: boolean, r: boolean, v: boolean) =>
    [
      "Lewy " + (l ? "✓" : "—"),
      "Prawy " + (r ? "✓" : "—"),
      "Obraz " + (v ? "✓" : "—"),
    ].join("   ·   ");
  return (
    <article
      data-xr-source={source}
      data-xr-active={active ? "true" : "false"}
      style={{
        flex: "1 1 255px",
        padding: 15,
        background: "#102438",
        borderRadius: 14,
      }}
    >
      <div
        style={{ display: "flex", justifyContent: "space-between", gap: 10 }}
      >
        <strong>{name}</strong>
        <span style={{ color: active ? "#61f1cf" : "#ffcf84" }}>{state}</span>
      </div>
      {usb && <strong style={{ color: usb === "mounted" || usb === "browser" ? "#61f1cf" : "#ffcf84" }}>
        USB · {powerLabels[usb]}
      </strong>}
      {usb && data.tracking && <div>{trackingLabels[data.tracking]}</div>}
      {usb && data.transfer && <div>{transferLabels[data.transfer]}</div>}
      {usb === "link" && (
        <div style={{ marginTop: 8 }}>
          Zamknij Quest Link w goglach. Otwórz Meta Quest Browser, wróć do karty Venom XR i wybierz wejście do VR.
        </div>
      )}
      {a && (
        <div style={{ color: "#a9c5de", marginTop: 8 }}>
          Ostatnie zdarzenie · {a.rider && "Rider-Pi · "}{attemptLabel(a.stage)} {a.error} · {stamp(a.received)}
          {usb !== "link" && waiting && !active && ["rider-visible", "rider-hidden", "ready"].includes(a.stage) && (
            <div>{!a.visible ? "Karta ukryta" : !a.focus ? "Karta bez fokusu" : "Karta z fokusem"} · brak potwierdzenia wejścia do VR</div>
          )}
        </div>
      )}
      {s ? (
        <>
          <section style={{ margin: "10px 0", borderLeft: "3px solid " + (active ? "#61f1cf" : "#809bb4"),
            padding: "6px 10px", background: "#0a1929" }}>
            <div style={{ color: active ? "#61f1cf" : "#a9c5de" }}>
              {active ? "Na żywo" : "Ostatni zapis · dane historyczne"} · {stamp(s.received)}
            </div>
            <strong>{input}</strong>
            <div>{target}</div>
            {active && s.signal !== undefined && !s.training && (
              <strong style={{ color: (s.signal & 7) === 7 ? "#61f1cf" : "#ffcf84" }}>
                {s.usbKeys ? "Obraz " + (s.signal & 4 ? "✓" : "—")
                  : "W próbce · " + flags(!!(s.signal & 1), !!(s.signal & 2), !!(s.signal & 4))}
              </strong>
            )}
          </section>
          {s.loona && (
            <div>
              Pilot Loony · przyjęte polecenia jazdy {s.loona.moves}
              {active && <div>Ostatnie przyjęte ustawienie prędkości · {s.loona.speed}/40</div>}
              <div><small>Potwierdzenie polecenia nie mierzy ruchu robota.</small></div>
            </div>
          )}
          {s.riderHolds !== undefined && (
            <div>{s.riderAck ? "Rider-Pi · potwierdzenia poleceń z Pi" : "DemoPi · polecenia symulowane"} · {s.riderHolds}</div>
          )}
          {s.riderAck && (
            <section style={{ border: "1px solid #37536a", borderRadius: 8, padding: 10, margin: "8px 0" }}>
              <strong>Rider-Pi · {riderState[s.riderAck.state]} · {s.riderAck.panel}</strong>
              {s.riderVideo && <div>Klatki z Pi {s.riderVideo.decoded} · W scenie {s.riderVideo.shown}
                {!!s.riderVideo.decoded && !s.riderVideo.shown && " · Brak obrazu w scenie"}</div>}
              <div>Włączenia jazdy {s.riderAck.arm} · Zwolnienia {s.riderAck.release} · Potwierdzenia STOP {s.riderAck.stop}</div>
              <div>Przód {s.riderAck.hold.forward} · Tył {s.riderAck.hold.backward} · Obrót L {s.riderAck.hold.left} / P {s.riderAck.hold.right}</div>
              <small>Licznik obejmuje odnowienia poleceń. Fizyczny ruch wymaga osobnego pomiaru.</small>
              {s.riderAck.error && <div role="alert">{liveErrors[s.riderAck.error] || "Błąd połączenia z Rider-Pi"}</div>}
            </section>
          )}
          {s.training?.robot && (
            <div
              data-training-robot={s.training.robot}
              style={{ color: "#61f1cf", marginBottom: 8 }}
            >
              {active ? "Symulacja" : "Ostatni profil"} ·{" "}
              {trainingNames[s.training.robot]}
            </div>
          )}
          {s.usbKeys ? (
            <div>
              <strong>Klawiatura USB · wejścia wirtualne</strong>
              <div>{s.touch?.status}</div>
            </div>
          ) : s.touch && <TouchDetails touch={s.touch} active={!!active} emulated={emulated} />}
          {s.trial && <strong>{trialLabel(s.trial)}</strong>}
          {s.resume && (
            <div>
              Po wznowieniu · wygaśnięcia podczas jazdy wirtualnej{" "}
              {s.resume.expired}
              <br />
              Maks. przerwa między klatkami XR {s.resume.renderMax} ms · obraz{" "}
              {s.resume.videoMax} ms
              <br />
              Nadzór · odpowiedzi {s.resume.replies} · maks. czas odpowiedzi{" "}
              {s.resume.replyMax} ms · odstęp wysyłania do {s.resume.gapMax} ms
            </div>
          )}
          {s.training ? (
            <div>
              <strong>
                Tor offline · cała sesja · {s.training.frames} klatek
              </strong>
              <div>
                Oba Touch z obrazem · {s.training.joint} · Oba drążki w ruchu z
                obrazem · {s.training.dual}
              </div>
              <div>
                Ukrycia XR · {s.training.hidden} · Wznowienia ·{" "}
                {s.training.resumed}
              </div>
              <div>
                Po ostatnim wznowieniu · oba Touch {s.training.afterJoint} · oba
                drążki {s.training.afterDual}
              </div>
            </div>
          ) : (
            <>
              {!s.usbKeys && <div>W sesji · {flags(s.left, s.right, s.video)}</div>}
              <div>
                Klatki · {s.frames}{" "}
                {s.video &&
                  s.width > 0 &&
                  s.height > 0 &&
                  " · " + s.width + " × " + s.height}
              </div>
              <div>{s.usbKeys ? "Obraz i klawiatura USB" : "Obraz i oba pady"} · {s.jointSamples} próbek</div>
              {!s.usbKeys && <div>Obraz i oba wychylone drążki · {s.dualStickSamples}</div>}
            </>
          )}
          {!s.riderAck && !s.loona && <div>Przycisk B · {s.stop ? "✓" : "—"}</div>}
        </>
      ) : (
        <div style={{ marginTop: 10 }}>
          Brak zapisanej sesji VR z tego źródła.
        </div>
      )}
    </article>
  );
}
export function Diagnostics({
  read,
  overlay = false,
  monitor = false,
}: {
  read: ReadAction;
  overlay?: boolean;
  monitor?: boolean;
}) {
  const [open, setOpen] = useState(monitor);
  const [report, setReport] = useState<Report | null>(null);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!open) return;
    let closed = false,
      timer: number;
    async function refresh() {
      try {
        const data = await read();
        if (!closed) {
          setNow(Date.now());
          setReport(data);
          setFailed(false);
        }
      } catch {
        if (!closed) {
          setReport(null);
          setFailed(true);
        }
      }
      if (!closed) timer = window.setTimeout(refresh, 400);
    }
    // Expire the live indicator even if a pending dashboard request never resolves.
    const clock = window.setInterval(() => setNow(Date.now()), 500);
    void refresh();
    return () => {
      closed = true;
      window.clearInterval(clock);
      window.clearTimeout(timer);
    };
  }, [open, read]);
  return (
    <div style={{ textAlign: "center" }}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          setReport(null);
          setFailed(false);
          setOpen(!open);
        }}
        style={{
          cursor: "pointer",
          color: "#87dbff",
          border: "1px solid #376583",
          borderRadius: 10,
          padding: "7px 12px",
          background: "#102438",
        }}
      >
        {open ? "Zwiń diagnostykę" : "Diagnostyka XR"}
      </button>
      {open && (
        <section
          aria-label="Diagnostyka XR"
          style={{
            ...(overlay
              ? ({
                  position: "fixed",
                  bottom: "12vh",
                  left: "50%",
                  transform: "translateX(-50%)",
                  width: "min(55vw,850px)",
                  maxHeight: "70vh",
                  overflowY: "auto",
                } as const)
              : {}),
            margin: "8px auto",
            maxWidth: 1050,
            background: "#061422",
            color: "#e5f3ff",
            textAlign: "left",
            font: "14px/1.6 system-ui",
            borderRadius: 16,
            padding: 12,
          }}
        >
          {failed ? (
            "Nie udało się odczytać telemetrii. Ponawiam…"
          ) : !report ? (
            "Pobieram telemetrię…"
          ) : (
            <>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <Card source="quest" now={now} name="Gogle Quest" data={report.quest} />
                <Card source="emulator" now={now} name="Emulator Quest 3" data={report.emulator} />
                {(report.other.session || report.other.attempt) && (
                  <Card source="other" now={now} name="Inne WebXR" data={report.other} />
                )}
              </div>
              <div style={{ color: "#adc6da", marginTop: 6 }}>
                Odczyt co 0,4 s · zielony przycisk oznacza wciśnięcie · × liczba
                naciśnięć · ✓ wykryto · — brak potwierdzenia
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}
