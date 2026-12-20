import { useEffect, useState } from "react";

import { trialLabel, type TrialReport } from "./trial";
import { trainingNames, type TouchReport } from "./telemetry";
function TouchDetails({
  touch: t,
  active,
}: {
  touch: TouchReport;
  active: boolean;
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
                active ? "P gaz" : "P spust",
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
              {left ? "Lewy" : "Prawy"} Touch ·{" "}
              {p.tracked ? "śledzony" : "brak śledzenia"}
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
                      left: 50 + p.values[0] * 43 + "%",
                      top: 50 + p.values[1] * 43 + "%",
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
                  !active ? "Spust" : left ? "Hamulec" : "Gaz",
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
                !active ? "Spust" : left ? "Hamulec" : "Gaz",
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
                    background: p.mask & (1 << i) ? "#127356" : "#223b50",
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
type Source = {
  attempt?: { received: string; stage: string; error: string };
  session?: {
    touch?: TouchReport;
    trial?: TrialReport;
    resume?: import("./resume").ResumeReport;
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
function Card({ name, data }: { name: string; data: Source }) {
  const { session: s, attempt: a } = data;
  const recent =
    s && Date.now() - Date.parse(s.received) < (s?.touch ? 3000 : 12000);
  const active = recent && s?.event === "sample";
  const state = !s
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
      {a && (
        <div style={{ color: "#a9c5de", marginTop: 8 }}>
          WebXR · {a.stage} {a.error} · {stamp(a.received)}
        </div>
      )}
      {s ? (
        <>
          <div style={{ margin: "8px 0" }}>Próbka · {stamp(s.received)}</div>
          {s.training?.robot && (
            <div
              data-training-robot={s.training.robot}
              style={{ color: "#61f1cf", marginBottom: 8 }}
            >
              {active ? "Symulacja" : "Ostatni profil"} ·{" "}
              {trainingNames[s.training.robot]}
            </div>
          )}
          {s.touch && <TouchDetails touch={s.touch} active={!!active} />}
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
              {active && s.signal !== undefined && (
                <strong style={{ color: "#61f1cf" }}>
                  W próbce ·{" "}
                  {flags(!!(s.signal & 1), !!(s.signal & 2), !!(s.signal & 4))}
                </strong>
              )}
              <div>W sesji · {flags(s.left, s.right, s.video)}</div>
              <div>
                Klatki · {s.frames}{" "}
                {s.video &&
                  s.width > 0 &&
                  s.height > 0 &&
                  " · " + s.width + " × " + s.height}
              </div>
              <div>Obraz i oba pady · {s.jointSamples} próbek</div>
              <div>Obraz i oba wychylone drążki · {s.dualStickSamples}</div>
            </>
          )}
          <div>Stop symulacji (B) · {s.stop ? "✓" : "—"}</div>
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
  useEffect(() => {
    if (!open) return;
    let closed = false,
      timer: number;
    async function refresh() {
      try {
        const data = await read();
        if (!closed) {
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
    void refresh();
    return () => {
      closed = true;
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
                <Card name="Emulator Quest 3" data={report.emulator} />
                <Card name="Gogle Quest" data={report.quest} />
                {(report.other.session || report.other.attempt) && (
                  <Card name="Inne WebXR" data={report.other} />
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
