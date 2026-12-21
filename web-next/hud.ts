import { driveChecks, steps, trialLabel, type TrialReport } from "./trial";
import type { Preview } from "./profile-preview";
import type { VisionHeader } from "./hud-vision";
import {
  profiles,
  driveScale,
  inputLabels,
  type InputMode,
  robots,
  type Robot,
  stick,
  type Hands,
  type Simulator,
} from "./controls";

const teal = "#61f1cf",
  muted = "#99afc4",
  ice = "#eef7ff",
  amber = "#ffca76";
export const width = 1536,
  height = 992;
export const screen = { x: 32, y: 92, w: 1088, h: 816 };

export function drawHUD(
  c: CanvasRenderingContext2D,
  sim: Simulator,
  input: Hands,
  live: boolean,
  vr: boolean,
  yaw: number,
  pitch: number,
  offline = false,
  instruction?: string,
  choice?: Robot,
  sample?: Preview,
  trial?: TrialReport,
  device?: ReturnType<typeof import("./physical").physicalPilot>,
  riderDemo = false,
  riderLive = false,
  inputMode?: InputMode,
  vision?: VisionHeader,
) {
  const idle = !vr && !offline && !live;
  const touchInput = inputMode === "touch";
  const riderKeys = inputMode === "usb";
  function box(
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    color: string,
  ) {
    c.fillStyle = color;
    c.beginPath();
    c.roundRect(x, y, w, h, r);
    c.fill();
  }
  function label(
    value: string,
    x: number,
    y: number,
    size = 22,
    color = ice,
    bold = false,
  ) {
    c.fillStyle = color;
    c.font = (bold ? "bold " : "") + size + "px Arial, sans-serif";
    c.fillText(value, x, y);
  }
  function line(x: number, y: number, u: number, v: number, color: string) {
    c.strokeStyle = color;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(u, v);
    c.stroke();
  }
  c.clearRect(0, 0, width, height);
  box(0, 0, width, height, 36, "#0b1421");
  c.lineWidth = 2;
  for (let i = 0; i < 3; i++) {
    c.lineWidth = 7;
    line(37 + i * 13, 33, 49 + i * 9, 59, teal);
  }
  c.lineWidth = 2;
  label(vision ? (riderLive ? "XR   /   RIDER-PI" : "XR   /   LOONA") : "VENOM   /   XR", 103, 36, 22, muted, true);
  label(inputMode ? inputLabels[inputMode] : "Okno przeglądarki", 103, 68, 23, teal, true);
  if (vision) {
    box(377, 9, 509, 74, 16, "#132334");
    c.font = "bold 22px Arial, sans-serif";
    c.fillStyle = teal;
    c.fillText(vision.title, 395, vision.detail ? 38 : 54, 473);
    c.fillStyle = vision.warning ? amber : ice;
    if (vision.detail) c.fillText(vision.detail, 395, 68, 473);
  } else label(
    riderLive ? "RIDER-PI    /    KAMERA" : riderDemo ? "RIDER-PI    /    DemoPi" : offline
      ? profiles[sim.robot].name + "    /    Klik L · profil"
      : idle ? "WYBIERZ ROBOTA" : "LOONA    •    FPV",
    393,
    55,
    23,
    muted,
    true,
  );
  box(911, 24, 209, 46, 23, live ? "#103732" : "#273343");
  label(
    live ? (riderLive ? "●   NA ŻYWO" : riderDemo ? "●   DEMO PI" : offline ? "●   OFFLINE" : "●   NA ŻYWO") : "○   BRAK WIDEO",
    936,
    54,
    20,
    live ? teal : muted,
    true,
  );
  label(riderLive ? "ROBOT FIZYCZNY" : device?.text.title ?? (idle ? "PRZED SESJĄ" : !vr && live ? "PODGLĄD" : "TYLKO SYMULACJA"), 1170, 55, device ? 19 : 24, amber, true);
  const { x, y, w, h } = screen;
  if (live) c.clearRect(x, y, w, h);
  else {
    box(x, y, w, h, 16, "#101f30");
    for (let i = 1; i < 16; i++)
      line(x + i * 68, y, x + i * 68, y + h, "#192e42");
    for (let i = 1; i < 12; i++)
      line(x, y + i * 68, x + w, y + i * 68, "#192e42");
    c.textAlign = "center";
    for (const radius of [92, 122, 166]) {
      c.beginPath();
      c.arc(576, 441, radius, 0, Math.PI * 2);
      c.strokeStyle = "#245062";
      c.stroke();
    }
    box(519, 405, 94, 72, 16, teal);
    box(529, 415, 74, 52, 9, "#101f30");
    c.beginPath();
    c.moveTo(621, 427);
    c.lineTo(651, 409);
    c.lineTo(651, 473);
    c.lineTo(621, 455);
    c.fillStyle = teal;
    c.fill();
    label(riderLive ? "Kamera Rider-Pi" : riderDemo ? "Obraz DemoPi" : offline ? "Tor offline" : idle ? "Panel sterowania" : "Kamera Loony", 576, 684, 38, ice, true);
    label(
      vr
        ? "Brak aktualnych klatek"
        : offline ? "Wybierz profil treningowy" : "Wybierz robota lub uruchom symulację",
      576,
      729,
      25,
      muted,
    );
    c.textAlign = "start";
  }
  if (choice) {
    box(x, y, w, h, 18, "#091828");
    label("Profil treningowy", 92, 196, 48, ice, true);
    label("Wyłącznie dane testowe   •   Napęd zablokowany", 94, 253, 29, teal);
    for (const [i, id] of robots.entries()) {
      const cx = 74 + i * 340;
      const p = profiles[id],
        selected = id === choice;
      box(cx, 326, 322, 358, 20, selected ? teal : "#183249");
      box(cx + 4, 330, 314, 350, 18, selected ? "#103732" : "#102233");
      label(
        (selected ? "●  " : "") + p.name,
        cx + 20,
        399,
        31,
        selected ? teal : ice,
        true,
      );
      [p.drive, p.turn, p.head, p.gas].forEach((feature, j) =>
        label(feature, cx + 20, 467 + j * 53, 24, ice),
      );
    }
    label("↔  Lewy drążek wybiera profil", 92, 771, 32, ice, true);
    label(
      "Puść spusty, wycentruj drążki i kliknij lewy, aby zatwierdzić.",
      92,
      828,
      29,
      muted,
    );
  } else if (sample) {
    box(52, 108, 1048, 84, 12, "rgba(4,15,28,.95)");
    label("API DEMO", 76, 158, 24, teal, true);
    label(sample.request, 254, 144, 24, ice, true);
    label(sample.response, 254, 174, 22, sample.ok ? teal : amber);
  }
  if (trial && !choice) {
    const n = trial.passed;
    const gas = input.right?.buttons[0]?.value ?? NaN;
    const brake = input.left?.buttons[0]?.value ?? NaN;
    const drive = !trial.auto && (n === 1 || n === 7);
    const checks = driveChecks(
      gas,
      brake,
      stick(input.left)[1],
      stick(input.right)[0],
    );
    if (drive) {
      // Keep all prompts for the same hand in one column, including on turns.
      const columns = [
        ["LEWY   X / Y", "Puść hamulec", "Drążek ↑", 0, 2],
        ["PRAWY   A / B", "Trzymaj spust", "Drążek → lub ←", 1, 3],
      ] as const;
      columns.forEach(([hand, trigger, axis, t, a], i) => {
        const x = 52 + i * 532;
        box(x, 661, 516, 115, 16, "rgba(4,15,28,.96)");
        label(hand, x + 24, 703, 26, i ? teal : "#ff918d", true);
        label(
          (checks[t] ? "✓ " : "○ ") + trigger,
          x + 24,
          750,
          24,
          checks[t] ? teal : amber,
          true,
        );
        label(
          (checks[a] ? "✓ " : "○ ") + axis,
          x + 272,
          750,
          24,
          checks[a] ? teal : amber,
          true,
        );
      });
    }
    const hint = drive
      ? !checks[0]
        ? "Puść lewy spust (X/Y)"
        : !checks[1]
          ? stick(input.left).some(Boolean) || stick(input.right)[0]
            ? "Przyspiesz prawym spustem (A/B)"
            : "Wciśnij prawy spust (A/B) i trzymaj"
          : !checks[2]
            ? "Trzymaj prawy spust i wychyl lewy drążek ↑"
            : !checks[3]
              ? "Trzymaj prawy spust i ↑. Dodaj prawy drążek →"
              : "Utrzymaj całą kombinację przez sekundę"
      : !trial.auto && (n === 0 || n === 6) && (!input.left || !input.right)
        ? !input.left && !input.right
          ? "Podnieś oba kontrolery Touch"
          : !input.left
            ? "Podnieś lewy Touch"
            : "Podnieś prawy Touch"
        : !trial.auto && (n === 0 || n === 6) && brake > 0.1
          ? "Puść lewy spust hamulca, potem puść resztę"
          : n === steps.length
            ? "Zaliczone · X kończy sesję"
            : trial.auto && n === 5
              ? "Symulacja ukrycia i powrotu XR"
              : steps[n];
    box(52, 784, 1048, 104, 16, "rgba(4,15,28,.96)");
    label(trialLabel(trial), 78, 838, 26, teal, true);
    label(hint, 362, 838, 27, ice, true);
    for (let i = 0; i < steps.length; i++)
      box(
        78 + i * 125,
        857,
        116,
        8,
        4,
        i < n ? teal : i === n ? amber : "#30465c",
      );
  }
  box(1144, 92, 360, 816, 18, "#132334");
  if (!vr && !offline) {
    label("Sterowanie", 1172, 159, 30, ice, true);
    label("PC", 1172, 255, 24, teal, true);
    label("Klawiatura", 1172, 295, 24);
    label("Quest", 1172, 395, 24, teal, true);
    label("Wejdź do VR, aby użyć", 1172, 435, 23);
    label("obu kontrolerów Touch", 1172, 470, 23);
    label("W oknie przeglądarki", 1172, 582, 22, muted);
    label("drążki przewijają stronę", 1172, 617, 22, muted);
    label("Napęd wyłączony", 1172, 865, 23, amber, true);
    label(live ? "Podgląd kamery Loony" : "Wybierz tryb sterowania", 36, 960, 24, muted);
    return;
  }
  if (device) {
    const arc = device.steer < 0 ? "w lewo" : device.steer > 0 ? "w prawo" : "prosto";
    const motion = sim.transition ? "Zmiana kierunku"
      : device.direction === "forward" ? "Przód · " + arc
      : device.direction === "backward" ? "Tył · " + arc
      : device.direction === "left" ? "Obrót w lewo"
      : device.direction === "right" ? "Obrót w prawo"
      : "Bez napędu";
    const target = device.headPosition;
    const accent = device.accepted && !sim.transition ? teal : amber;
    label(device.text.throttle, 1168, 136, 21, muted, true);
    label(device.speed + " / 40", 1168, 195, 46, accent, true);
    box(1168, 218, 312, 12, 6, "#30465c");
    if (device.speed) box(1168, 218, 312 * device.speed / 40, 12, 6, accent);
    label(motion, 1168, 274, 26, ice, true);

    // Servo setpoint, not degrees or feedback. The two travel ranges differ.
    box(1160, 305, 328, 156, 16, "#091828");
    label("Kamera · cel", 1178, 345, 21, muted, true);
    label(String(target), 1406, 345, 26, teal, true);
    const offset = (target - 400) / (target < 400 ? 100 : 150);
    line(1184, 385, 1464, 385, "#385269");
    line(1324, 374, 1324, 396, muted);
    box(1316 + 140 * offset, 377, 16, 16, 8, teal);
    label("Dół", 1177, 432, 19, muted);
    label(inputMode === "keyboard" ? "M · 400" : "Klik · 400", 1285, 432, 18, ice);
    label("Góra", 1424, 432, 19, muted);
    if (device.error) label(device.text.retry, 1168, 516, 19, "#ff918d", true);
    else label(inputMode === "keyboard" ? "B   STOP     Esc   Wyjście" : "B   STOP        X   Wyjście", 1168, 516, 22, ice, true);
  } else if (riderLive) {
    const turn = sim.spin < 0 ? "lewo" : "prawo";
    const direction = sim.speed ? (sim.speed > 0 ? "Przód" : "Tył") +
      (sim.spin ? " · łuk w " + turn : "") : sim.spin ? "Obrót w " + turn : "Brak żądania jazdy";
    label("Polecenie operatora", 1168, 142, 24, ice, true);
    label(direction, 1168, 195, 25, sim.moving ? teal : amber, true);
    box(1160, 222, 330, 228, 16, "#091828");
    (riderKeys ? ["Spacja   Włącz jazdę", "↑ / ↓   Przód i tył", "← / →   Obrót w miejscu", "Puść strzałkę po ruchu", "B / Esc   STOP i wyjście"] :
      touchInput ? ["Lewy   Jazda i łuki", "Prawy ↔   Obrót", "Spust P   Przyspiesz", "Spust L   Hamulec", "B   STOP     X   Wyjście"] : ["U Przyspiesz  Q Hamulec", "W / S   Przód i tył", "A / D   Łuk w ruchu", "← / →   Obrót w miejscu", "B   STOP     Esc   Wyjście"]).forEach((line, i) =>
      label(line, 1178, 259 + i * 41, 22, i === 4 ? "#ff918d" : ice, true));
    label(riderKeys ? "USB · impuls do 350 ms" : "Limit wejścia 25%", 1168, 512, 22, amber, true);
  } else {
    label("Pozycja w symulatorze", 1168, 142, 24, ice, true);
    box(1168, 166, 312, 312, 12, "#091828");
    for (let i = 1; i < 8; i++) {
      line(1168 + 39 * i, 166, 1168 + 39 * i, 478, "#183249");
      line(1168, 166 + 39 * i, 1480, 166 + 39 * i, "#183249");
    }
    c.save();
    c.translate(1324 + sim.x * 135, 322 - sim.y * 135);
    c.rotate(sim.heading);
    c.fillStyle = teal;
    c.beginPath();
    c.moveTo(0, -20);
    c.lineTo(16, 16);
    c.lineTo(0, 9);
    c.lineTo(-16, 16);
    c.fill();
    c.restore();
    label(
      sim.moving ? "●   RUCH WIRTUALNY" : "■   POSTÓJ",
      1170,
      523,
      22,
      sim.moving ? teal : amber,
      true,
    );
  }
  for (const [i, pad] of [input.left, input.right].entries()) {
    const cx = 1242 + i * 164;
    const [dx, dy] = stick(pad);
    box(cx - 55, 560, 110, 110, 55, "#081726");
    line(cx - 45, 615, cx + 45, 615, "#385269");
    line(cx, 570, cx, 660, "#385269");
    box(cx - 12 + dx * 37, 603 - dy * 37, 24, 24, 12, pad ? teal : "#536b80");
    c.textAlign = "center";
    const side = i ? "Prawy" : "Lewy";
    const hand = touchInput ? (i ? "A/B" : "X/Y") : side;
    const labelText = touchInput ? hand + (pad ? " · OK" : " · brak")
      : inputMode === "keyboard" ? (i ? "Strzałki" : "WASD")
      : riderKeys ? (i ? "← / →" : "↑ / ↓") : hand;
    label(labelText, cx, 709, 22, pad ? teal : touchInput ? "#ff918d" : muted, true);
    c.textAlign = "start";
  }
  if (device) {
    label("Lewy · jazda", 1168, 754, 19, muted, true);
    label("Prawy · obrót", 1332, 754, 19, muted, true);
  } else {
    const angle = Math.round(sim.pitch);
    label(
      sim.robot === "rider"
        ? `Jazda ${Math.round(sim.speed * (riderLive ? 25 : 100))}%`
        : "Głowa   " + (angle > 0 ? "+" : "") + angle + "°",
      1168,
      757,
      23,
      ice,
      true,
    );
    label(sim.robot === "rider" ? `Skręt ${Math.round(sim.spin * (riderLive ? 25 : 100))}%` : vr ? yaw + "° / " + pitch + "° VR" : "—", 1340, 757, 18, muted);
  }
  const triggers = riderKeys ? [] : [input.left, input.right];
  for (const [i, pad] of triggers.entries()) {
    // Raw trigger pressure stays on the controller. Here the multiplier
    // describes the available stick range, independent of actual speed.
    const raw = pad?.buttons[0]?.value;
    const valid = raw !== undefined && Number.isFinite(raw) && raw >= 0 && raw <= 1;
    const value = valid ? (i ? driveScale(raw) : raw) : 0;
    const reading = i ? "×" + value.toFixed(2).replace(".", ",") : Math.round(value * 100) + "%";
    const y = 808 + i * 57;
    const accent = i ? teal : "#ff918d";
    label(inputMode === "keyboard" ? (i ? "U   PRZYSPIESZ" : "Q   HAMULEC")
      : i ? "P   PRZYSPIESZ" : "L   HAMULEC", 1168, y, 22, accent, true);
    c.textAlign = "right";
    label(valid ? reading : "—", 1480, y, 22, ice, true);
    c.textAlign = "start";
    box(1168, y + 12, 312, 9, 4, "#30465c");
    if (value > 0) box(1168, y + 12, 312 * value, 9, 4, accent);
  }
  const status = vr
    ? (instruction ?? sim.guard.status)
    : live ? "Wybierz sterowanie lub symulację" : "Wejdź do VR, aby użyć Touch";
  if (device || riderLive) {
    const stopped = !!device?.error || status.startsWith("STOP");
    const color = stopped ? "#ff918d" : device?.accepted || status.startsWith("Pi potwierdził") ? teal : amber;
    box(32, 922, 1472, 56, 14, stopped ? "#381e2b" : "#132334");
    box(54, 942, 16, 16, 8, color);
    c.fillStyle = color;
    c.font = "bold 28px Arial, sans-serif";
    c.fillText(status, 90, 960, 1388);
    return;
  }
  label("Lewy  •  jazda", 36, 960, 24, teal, true);
  label(
    sim.robot === "rider"
      ? "Prawy  •  obrót"
      : sim.robot === "loona"
        ? "Prawy  •  kamera / obrót"
        : "Prawy  •  głowa / obrót",
    266,
    960,
    24,
    ice,
  );
  label(
    status,
    600,
    960,
    24,
    status.startsWith("STOP") ? "#ff918d" : amber,
    true,
  );
  label(!vr ? "Tryb okna" : inputMode === "keyboard" ? "Esc   Wyjście" : "X   Wyjście", 1294, 960, 24, ice);
}
