import { field, type Play, reach } from "../simulation/play.logic.ts";

const ringThickness = 4;
const ringRadius = 14;

export function drawPlay(pen: CanvasRenderingContext2D, play: Play, light: HTMLImageElement): void {
  pen.fillStyle = "#22262b";
  pen.fillRect(0, 0, field.width, field.height);
  if (light.complete) {
    pen.drawImage(light, play.light.x - reach, play.light.y - reach, 2 * reach, 2 * reach);
  }
  pen.strokeStyle = "#d8d4cb";
  pen.lineWidth = ringThickness;
  pen.beginPath();
  pen.arc(play.ring.x, play.ring.y, ringRadius, 0, 2 * Math.PI);
  pen.stroke();
}
