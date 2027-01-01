import type { Box } from "@melodic-software/design-system";

interface Lamp {
  readonly isLit: boolean;
  readonly strength: number;
  readonly turn: number;
  readonly weather: "clear" | "fog";
}
interface Look {
  readonly color: (name: string) => string;
  readonly unit: number;
}

export const lastStep = 40;

const horizon = 0.62;
const lampPlace = { x: 0.5, y: 0.4 };
const shipPlace = { x: 0.4, y: 0.7 };
const shipInUnits = { half: 3, above: 3, cabin: { fromTheBow: 2, width: 1.5, height: 2 } };
const lampInUnits = 1.5;
const bandInUnits = { belowTheLamp: 3, height: 2 };
const beam = { reach: { clear: 0.8, fog: 0.35 }, halfAngle: 0.16 };

/** Where the ship is in the window, so a card can stand beside it. */
export function shipBox({ clientWidth, clientHeight }: HTMLCanvasElement, unit: number): Box {
  const [x, y] = [clientWidth * shipPlace.x, clientHeight * shipPlace.y];
  const { half, above } = shipInUnits;
  return { left: x - half * unit, right: x + half * unit, top: y - above * unit, bottom: y + unit };
}

/** The sea at night in the colors of the look, which a canvas has to ask for. */
export function paintNight(canvas: HTMLCanvasElement, lamp: Lamp, { color, unit }: Look): void {
  const { clientWidth: width, clientHeight: height } = canvas;
  canvas.width = width * devicePixelRatio;
  canvas.height = height * devicePixelRatio;
  const pen = canvas.getContext("2d") as CanvasRenderingContext2D;
  pen.scale(devicePixelRatio, devicePixelRatio);
  const fill = (name: string, box: readonly [number, number, number, number]): void => {
    pen.fillStyle = color(name);
    pen.fillRect(...box);
  };
  const [x, y] = [width * lampPlace.x, height * lampPlace.y];
  const lampSize = lampInUnits * unit;
  const lampY = y - lampSize / 2;

  fill("table", [0, 0, width, height]);
  fill("slot", [0, height * horizon, width, height]);
  if (lamp.isLit) {
    const angle = Math.PI - (lamp.turn / lastStep) * Math.PI;
    const reach = width * beam.reach[lamp.weather];
    const glow = pen.createRadialGradient(x, lampY, 0, x, lampY, reach);
    glow.addColorStop(0, `color-mix(in srgb, ${color("changed")} ${lamp.strength}%, transparent)`);
    glow.addColorStop(1, `color-mix(in srgb, ${color("changed")} 0%, transparent)`);
    pen.fillStyle = glow;
    pen.beginPath();
    pen.moveTo(x, lampY);
    pen.arc(x, lampY, reach, angle - beam.halfAngle, angle + beam.halfAngle);
    pen.fill();
  }
  fill("cap-side", [x - unit, y, 2 * unit, height * horizon - y + unit]);
  fill("needle", [
    x - unit,
    y + bandInUnits.belowTheLamp * unit,
    2 * unit,
    bandInUnits.height * unit,
  ]);
  fill(lamp.isLit ? "changed" : "glass-lit", [x - lampSize / 2, y - lampSize, lampSize, lampSize]);

  const ship = shipBox(canvas, unit);
  pen.fillStyle = color("on-glass");
  pen.beginPath();
  pen.moveTo(ship.left, ship.bottom - unit);
  pen.lineTo(ship.right, ship.bottom - unit);
  pen.lineTo(ship.right - unit, ship.bottom);
  pen.lineTo(ship.left + unit, ship.bottom);
  pen.fill();
  const { fromTheBow, width: wide, height: high } = shipInUnits.cabin;
  fill("cap-down", [ship.left + fromTheBow * unit, ship.top + unit, wide * unit, high * unit]);
}
