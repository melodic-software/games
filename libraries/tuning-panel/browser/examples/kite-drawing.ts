import type { Box } from "@melodic-software/design-system";
import type { Values } from "@melodic-software/tuning-panel";

type Settings = Readonly<Record<string, Values["values"][string]["now"]>>;

export const settingsOf = (...lists: readonly Values[]): Settings =>
  Object.fromEntries(
    lists.flatMap(({ values }) => Object.entries(values).map(([id, { now }]) => [id, now])),
  );

const size = 0.2;
const thickness: Readonly<Record<string, number>> = { nylon: 1, silk: 0.75, paper: 0.5 };
const placeOf = (share: number): { x: number; y: number } => ({
  x: innerWidth * share,
  y: innerHeight * 0.36,
});

/** Where a kite is in the window. */
export function kiteBox(share: number): Box {
  const { x, y } = placeOf(share);
  const half = innerHeight * size;
  return { left: x - half * 0.8, right: x + half * 0.8, top: y - half, bottom: y + half * 1.6 };
}

export function paintSky(pen: CanvasRenderingContext2D, light: number): void {
  const sky = pen.createLinearGradient(0, 0, 0, innerHeight);
  sky.addColorStop(0, `hsl(212 45% ${8 + light * 0.45}%)`);
  sky.addColorStop(1, `hsl(200 40% ${14 + light * 0.6}%)`);
  pen.fillStyle = sky;
  pen.fillRect(0, 0, innerWidth, innerHeight);
}

/** One kite whose every value can be seen. `share` says how far to the right it flies. */
export function paintKite(pen: CanvasRenderingContext2D, settings: Settings, share: number): void {
  const wind = Number(settings["windSpeed"]);
  const soft = Number(settings["billow"]) / 100;
  const half = innerHeight * size;
  const { x, y } = placeOf(share);
  pen.save();
  pen.translate(x, y);
  pen.rotate((wind - 9) * 0.035);

  pen.strokeStyle = String(settings["trim"]);
  pen.lineWidth = settings["tails"] === "rope" ? half * 0.05 : half * 0.025;
  pen.setLineDash(settings["tails"] === "rope" ? [half * 0.05, half * 0.07] : []);
  pen.lineCap = "round";
  pen.beginPath();
  pen.moveTo(0, half);
  for (let step = 1; step <= 24; step += 1) {
    const wave = settings["gusts"] ? 0.16 : 0.04;
    pen.lineTo(Math.sin(step / 2.4) * half * wave, half + (step / 24) * half * 0.9);
  }
  pen.stroke();
  pen.setLineDash([]);

  const bend = half * 0.35 * soft;
  pen.fillStyle = String(settings["sail"]);
  pen.globalAlpha = thickness[String(settings["cloth"])] ?? 1;
  pen.beginPath();
  pen.moveTo(0, -half);
  pen.quadraticCurveTo(half * 0.35 + bend, -half * 0.55 - bend, half * 0.7, -half * 0.15);
  pen.quadraticCurveTo(half * 0.35 + bend, half * 0.45 + bend, 0, half);
  pen.quadraticCurveTo(-half * 0.35 - bend, half * 0.45 + bend, -half * 0.7, -half * 0.15);
  pen.quadraticCurveTo(-half * 0.35 - bend, -half * 0.55 - bend, 0, -half);
  pen.fill();
  pen.globalAlpha = 1;
  pen.lineWidth = half * 0.03;
  pen.beginPath();
  pen.moveTo(0, -half);
  pen.lineTo(0, half);
  pen.moveTo(-half * 0.7, -half * 0.15);
  pen.lineTo(half * 0.7, -half * 0.15);
  pen.stroke();
  pen.restore();
}
