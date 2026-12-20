import { stick, type Hands, type Simulator } from "./controls";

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
) {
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
  label("VENOM   /   XR", 103, 56, 30, ice, true);
  label("LOONA    •    FPV", 393, 55, 23, muted, true);
  box(911, 24, 209, 46, 23, live ? "#103732" : "#273343");
  label(
    live ? "●   NA ŻYWO" : "○   BRAK WIDEO",
    936,
    54,
    20,
    live ? teal : muted,
    true,
  );
  label("TYLKO SYMULACJA", 1170, 55, 24, amber, true);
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
    label("Kamera Loony", 576, 684, 38, ice, true);
    label(
      vr
        ? "Brak aktualnych klatek"
        : "Włącz podgląd lub wejdź do VR bez obrazu",
      576,
      729,
      25,
      muted,
    );
    c.textAlign = "start";
  }
  box(1144, 92, 360, 816, 18, "#132334");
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
  for (const [i, pad] of [input.left, input.right].entries()) {
    const cx = 1242 + i * 164;
    const [dx, dy] = stick(pad);
    box(cx - 55, 560, 110, 110, 55, "#081726");
    line(cx - 45, 615, cx + 45, 615, "#385269");
    line(cx, 570, cx, 660, "#385269");
    box(cx - 12 + dx * 37, 603 - dy * 37, 24, 24, 12, pad ? teal : "#536b80");
    label(
      (i ? "R" : "L") + (pad ? "  OK" : "  —"),
      cx - 26,
      709,
      23,
      pad ? teal : muted,
      true,
    );
  }
  line(1168, 743, 1480, 743, "#29465a");
  label("Głowa", 1168, 792, 23, muted);
  label(vr ? yaw + "°  /  " + pitch + "°" : "—", 1292, 792, 23);
  label("Ekran", 1168, 837, 23, muted);
  label(sim.distance.toFixed(2) + " m", 1292, 837, 23);
  label(
    sim.ready
      ? "Spust R + drążek L"
      : vr
        ? "Puść spust • oba Touch"
        : "Touch aktywne w VR",
    1168,
    883,
    21,
    teal,
  );
  label("L   Kierunek", 36, 960, 24, teal, true);
  label("R   Ekran ↕  /  dystans ↔", 277, 960, 24, ice);
  label("A   Reset", 698, 960, 24, ice);
  label("B   Stop symulacji", 926, 960, 24, amber);
  label("X   Wyjdź z VR", 1294, 960, 24, ice);
}
