import { useState, useRef, useImperativeHandle, type Ref } from "react";
import type { Hands, Robot, Pad } from "./controls";
import { bindings } from "./bindings";

export type TouchDisplay = { show: (hands: Hands) => void };
function read(pad?: Pad) {
  return {
    online: !!pad,
    x: Math.round((pad?.axes[2] ?? 0) * 100),
    y: Math.round(-(pad?.axes[3] ?? 0) * 100),
    values: [0, 1, 3, 4, 5].map((i) =>
      Math.round((pad?.buttons[i]?.value ?? 0) * 100),
    ),
  };
}
export function TouchView({
  ref,
  robot,
  selectable,
}: {
  ref: Ref<TouchDisplay>;
  robot?: Robot;
  selectable: boolean;
}) {
  const [pads, setPads] = useState({ left: read(), right: read() });
  const previous = useRef("");
  useImperativeHandle(
    ref,
    () => ({
      show(hands) {
        const next = { left: read(hands.left), right: read(hands.right) };
        const key = JSON.stringify(next);
        if (previous.current !== key) {
          previous.current = key;
          setPads(next);
        }
      },
    }),
    [],
  );
  return (
    <>
      {(["left", "right"] as const).map((side) => {
        const left = side === "left",
          p = pads[side],
          accent = left ? "#64f6cf" : "#88c6ff";
        const sx = left ? 66 : 134,
          fx = 200 - sx;
        const lit = (i: number) => (p.values[i] ? accent : "#263949");
        return (
          <section
            key={side}
            data-pad={side}
            aria-label={left ? "Lewy Touch" : "Prawy Touch"}
            style={{
              position: "fixed",
              zIndex: 10001,
              [side]: "1vw",
              top: "45%",
              transform: "translateY(-50%)",
              width: "min(21vw,235px,40vh)",
              padding: "clamp(6px,1vw,14px)",
              boxSizing: "border-box",
              borderRadius: 20,
              border: "1px solid #385063",
              background: "#081622f5",
              color: "#e5f3ff",
              font: "clamp(11px,1.55vh,15px)/1.3 system-ui",
              pointerEvents: "none",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <strong>{left ? "Lewy" : "Prawy"} Touch</strong>
              <span style={{ color: p.online ? accent : "#ffbf65" }}>
                {p.online ? "● WebXR" : "Brak sygnału"}
              </span>
            </div>
            <svg
              viewBox="0 0 200 200"
              style={{ width: "100%", display: "block" }}
              aria-hidden="true"
            >
              <defs>
                <linearGradient id={side} x2="0.35" y2="1">
                  <stop stopColor="#f8fcff" />
                  <stop offset="1" stopColor="#889bad" />
                </linearGradient>
              </defs>
              <g transform={left ? "" : "translate(200 0) scale(-1 1)"}>
                <path
                  d="M56 54 Q15 54 28 24 Q50 4 75 28Z"
                  fill={lit(0)}
                  stroke="#9eafbf"
                  strokeWidth="2"
                />
                <path
                  d="M30 105 Q8 24 96 24 Q185 24 175 89 Q171 116 135 126 L102 180 Q92 200 60 185 Q42 177 43 159Z"
                  fill={"url(#" + side + ")"}
                />
                <path
                  d="M129 111 Q156 111 146 132 L132 151 Q117 154 117 141Z"
                  fill={lit(1)}
                  stroke="#b4c6d9"
                  strokeWidth="2"
                />
              </g>
              <ellipse
                cx="100"
                cy="79"
                rx="72"
                ry="51"
                fill="#121e2c"
                stroke="#647889"
                strokeWidth="2"
              />
              <circle
                cx={sx}
                cy="73"
                r="31"
                fill="#020a10"
                stroke={p.x || p.y ? accent : "#45596c"}
                strokeWidth="2"
              />
              <path d={`M${sx - 29} 73h58 M${sx} 44v58`} stroke="#415366" />
              <circle
                cx={sx + p.x * 0.15}
                cy={73 - p.y * 0.15}
                r="14"
                fill={lit(2)}
                stroke={p.x || p.y || p.values[2] ? accent : "#8296a7"}
                strokeWidth="3"
              />
              {[3, 4].map((i) => (
                <g
                  key={i}
                  transform={`translate(${fx + (i === 3 ? (left ? -14 : 14) : 0)} ${i === 3 ? 95 : 59})`}
                >
                  <circle r="15" fill={lit(i)} stroke="#77899a" />
                  <text
                    textAnchor="middle"
                    y="5"
                    fontSize="15"
                    fontWeight="bold"
                    fill={p.values[i] ? "#001223" : "white"}
                  >
                    {bindings[side][i][2][0]}
                  </text>
                </g>
              ))}
              <text
                x="100"
                y="165"
                textAnchor="middle"
                fontSize="14"
                fontWeight="bold"
                fill="#1a3042"
              >
                {left ? "L" : "R"}
              </text>
            </svg>
            <div style={{ textAlign: "center", fontWeight: 600 }}>
              {robot === "rider" || robot === "loona"
                ? left
                  ? robot === "rider" ? "W/S jazda · A/D łuki" : "W/S przód i tył"
                  : robot === "rider"
                    ? "↔ obrót w miejscu"
                    : "↕ głowa · ↔ skręt"
                : left
                  ? "W/S jazda · A/D skręt"
                  : "↕ głowa · ↔ obrót"}
            </div>
            <div
              data-axes={p.x + "," + p.y}
              style={{
                textAlign: "center",
                color: accent,
                fontVariantNumeric: "tabular-nums",
                margin: "5px 0 10px",
              }}
            >
              X {p.x}%　Y {p.y}%
            </div>
            {bindings[side].map(([id, key, label], i) => (
              <div
                key={id}
                data-control={id}
                data-value={p.values[i]}
                style={{
                  display: "flex",
                  gap: 8,
                  alignItems: "center",
                  marginTop: 4,
                  borderRadius: 7,
                  padding: "0.5vh 7px",
                  background: p.values[i] ? accent : "#172838",
                  color: p.values[i] ? "#031522" : "inherit",
                }}
              >
                <kbd
                  style={{
                    fontWeight: 700,
                    width: 17,
                    textAlign: "center",
                    border: "1px solid currentColor",
                    borderRadius: 4,
                  }}
                >
                  {key}
                </kbd>
                {robot && i === 2
                  ? left
                    ? selectable ? "Wybór profilu" : label
                    : robot === "rider"
                      ? "Bez funkcji"
                      : label
                  : label}
                {i < 2 && (
                  <span style={{ marginLeft: "auto" }}>{p.values[i]}%</span>
                )}
              </div>
            ))}
          </section>
        );
      })}
    </>
  );
}
