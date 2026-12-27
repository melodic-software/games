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

const horizon = 0.62;
const lampPlace = { x: 0.5, y: 0.4 };
const shipPlace = { x: 0.4, y: 0.7 };

/** Where the ship is in the window, so a card can stand beside it. */
export function shipBox({ clientWidth, clientHeight }: HTMLCanvasElement, unit: number): Box {
  const [x, y] = [clientWidth * shipPlace.x, clientHeight * shipPlace.y];
  return { left: x - 3 * unit, right: x + 3 * unit, top: y - 3 * unit, bottom: y + unit };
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
  const lampY = y - 0.75 * unit;

  fill("table", [0, 0, width, height]);
  fill("slot", [0, height * horizon, width, height]);
  if (lamp.isLit) {
    const angle = Math.PI - (lamp.turn / 40) * Math.PI;
    const reach = width * (lamp.weather === "fog" ? 0.35 : 0.8);
    const glow = pen.createRadialGradient(x, lampY, 0, x, lampY, reach);
    glow.addColorStop(0, `color-mix(in srgb, ${color("changed")} ${lamp.strength}%, transparent)`);
    glow.addColorStop(1, `color-mix(in srgb, ${color("changed")} 0%, transparent)`);
    pen.fillStyle = glow;
    pen.beginPath();
    pen.moveTo(x, lampY);
    pen.arc(x, lampY, reach, angle - 0.16, angle + 0.16);
    pen.fill();
  }
  fill("cap-side", [x - unit, y, 2 * unit, height * horizon - y + unit]);
  fill("needle", [x - unit, y + 3 * unit, 2 * unit, 2 * unit]);
  fill(lamp.isLit ? "changed" : "glass-lit", [
    x - 0.75 * unit,
    y - 1.5 * unit,
    1.5 * unit,
    1.5 * unit,
  ]);

  const ship = shipBox(canvas, unit);
  pen.fillStyle = color("cap");
  pen.beginPath();
  pen.moveTo(ship.left, ship.bottom - unit);
  pen.lineTo(ship.right, ship.bottom - unit);
  pen.lineTo(ship.right - unit, ship.bottom);
  pen.lineTo(ship.left + unit, ship.bottom);
  pen.fill();
  fill("cap-down", [ship.left + 2 * unit, ship.top + unit, 1.5 * unit, 2 * unit]);
}
