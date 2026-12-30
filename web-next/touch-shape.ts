export const touchShape = {
  trigger: "M56 54 Q15 54 28 24 Q50 4 75 28Z",
  body: "M30 105 Q8 24 96 24 Q185 24 175 89 Q171 116 135 126 L102 180 Q92 200 60 185 Q42 177 43 159Z",
  grip: "M129 111 Q156 111 146 132 L132 151 Q117 154 117 141Z",
};

export type ScanButton = "trigger" | "grip" | "A" | "B" | "X" | "Y";

export function drawScanPad(ctx: CanvasRenderingContext2D, left: boolean, active: ScanButton[]) {
  const sx = left ? 66 : 134;
  const fx = 200 - sx;
  const fill = (button: ScanButton) => active.includes(button) ? "#61f1cf" : "#263949";
  ctx.save();
  if (!left) { ctx.translate(200, 0); ctx.scale(-1, 1); }
  for (const [shape, color] of [[touchShape.trigger, fill("trigger")], [touchShape.body, "#c5d4df"], [touchShape.grip, fill("grip")]]) {
    ctx.fillStyle = color;
    ctx.fill(new Path2D(shape));
  }
  ctx.restore();
  function ellipse(x: number, y: number, rx: number, ry: number, color: string) {
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = color; ctx.fill();
  }
  ellipse(100, 79, 72, 51, "#121e2c");
  ellipse(sx, 73, 29, 29, "#020a10");
  ellipse(sx, 73, 14, 14, "#52697a");
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.font = "bold 22px sans-serif";
  const keys: ScanButton[] = left ? ["X", "Y"] : ["A", "B"];
  keys.forEach((key, index) => {
    const x = index ? fx : fx + (left ? -14 : 14);
    const y = index ? 59 : 95;
    ellipse(x, y, 16, 16, fill(key));
    ctx.fillStyle = active.includes(key) ? "#071728" : "#ebf7ff";
    ctx.fillText(key, x, y);
  });
  ctx.fillStyle = "#1a3042";
  ctx.fillText(left ? "L" : "R", 88, 160);
}
