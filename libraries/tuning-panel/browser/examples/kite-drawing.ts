import type { Box } from "@melodic-software/design-system";
import type { Values } from "@melodic-software/tuning-panel";
import { kites } from "@melodic-software/tuning-values/fixture-values.ts";

type Settings = Readonly<Record<string, Values["values"][string]["now"]>>;

export const settingsOf = (...lists: readonly Values[]): Settings =>
  Object.fromEntries(
    lists.flatMap(({ values }) => Object.entries(values).map(([id, { now }]) => [id, now])),
  );

const size = 0.2;
const flyingHeight = 0.36;
const uprightWind = kites.values.windSpeed.start;
const leanPerWind = 0.035;
const softest = kites.values.billow.max;

const outlineInHalfHeights = {
  wingTip: { x: 0.7, y: -0.15 },
  upperEdge: { x: 0.35, y: -0.55 },
  lowerEdge: { x: 0.35, y: 0.45 },
  billow: 0.35,
  stick: 0.03,
};
const tailInHalfHeights = {
  length: 0.9,
  ribbon: 0.025,
  rope: 0.05,
  knot: 0.05,
  betweenKnots: 0.07,
};
const swingInHalfHeights = { calm: 0.04, gusts: 0.16 };
const roomInHalfHeights = { beside: 0.8, below: 1.6 };

const tailPieces = 24;
const piecesPerRadian = 2.4;

const skyLightness = {
  top: { night: 8, perDaylight: 0.45 },
  bottom: { night: 14, perDaylight: 0.6 },
};
const thickness: Readonly<Record<string, number>> = { nylon: 1, silk: 0.75, paper: 0.5 };
const placeOf = (share: number): { x: number; y: number } => ({
  x: innerWidth * share,
  y: innerHeight * flyingHeight,
});

/** Where a kite is in the window. */
export function kiteBox(share: number): Box {
  const { x, y } = placeOf(share);
  const half = innerHeight * size;
  return {
    left: x - half * roomInHalfHeights.beside,
    right: x + half * roomInHalfHeights.beside,
    top: y - half,
    bottom: y + half * roomInHalfHeights.below,
  };
}

export function paintSky(pen: CanvasRenderingContext2D, light: number): void {
  const { top, bottom } = skyLightness;
  const sky = pen.createLinearGradient(0, 0, 0, innerHeight);
  sky.addColorStop(0, `hsl(212 45% ${top.night + light * top.perDaylight}%)`);
  sky.addColorStop(1, `hsl(200 40% ${bottom.night + light * bottom.perDaylight}%)`);
  pen.fillStyle = sky;
  pen.fillRect(0, 0, innerWidth, innerHeight);
}

/** One kite whose every value can be seen. `share` says how far to the right it flies. */
export function paintKite(pen: CanvasRenderingContext2D, settings: Settings, share: number): void {
  const wind = Number(settings["windSpeed"]);
  const soft = Number(settings["billow"]) / softest;
  const half = innerHeight * size;
  const { x, y } = placeOf(share);
  pen.save();
  pen.translate(x, y);
  pen.rotate((wind - uprightWind) * leanPerWind);

  pen.strokeStyle = String(settings["trim"]);
  const isRope = settings["tails"] === "rope";
  pen.lineWidth = half * (isRope ? tailInHalfHeights.rope : tailInHalfHeights.ribbon);
  pen.setLineDash(
    isRope ? [half * tailInHalfHeights.knot, half * tailInHalfHeights.betweenKnots] : [],
  );
  pen.lineCap = "round";
  pen.beginPath();
  pen.moveTo(0, half);
  const wave = settings["gusts"] ? swingInHalfHeights.gusts : swingInHalfHeights.calm;
  for (let piece = 1; piece <= tailPieces; piece += 1) {
    pen.lineTo(
      Math.sin(piece / piecesPerRadian) * half * wave,
      half + (piece / tailPieces) * half * tailInHalfHeights.length,
    );
  }
  pen.stroke();
  pen.setLineDash([]);

  const { wingTip, upperEdge, lowerEdge, billow, stick } = outlineInHalfHeights;
  const bend = half * billow * soft;
  const tip = { x: half * wingTip.x, y: half * wingTip.y };
  const above = { x: half * upperEdge.x + bend, y: half * upperEdge.y - bend };
  const below = { x: half * lowerEdge.x + bend, y: half * lowerEdge.y + bend };
  pen.fillStyle = String(settings["sail"]);
  pen.globalAlpha = thickness[String(settings["cloth"])] ?? 1;
  pen.beginPath();
  pen.moveTo(0, -half);
  pen.quadraticCurveTo(above.x, above.y, tip.x, tip.y);
  pen.quadraticCurveTo(below.x, below.y, 0, half);
  pen.quadraticCurveTo(-below.x, below.y, -tip.x, tip.y);
  pen.quadraticCurveTo(-above.x, above.y, 0, -half);
  pen.fill();
  pen.globalAlpha = 1;
  pen.lineWidth = half * stick;
  pen.beginPath();
  pen.moveTo(0, -half);
  pen.lineTo(0, half);
  pen.moveTo(-tip.x, tip.y);
  pen.lineTo(tip.x, tip.y);
  pen.stroke();
  pen.restore();
}
