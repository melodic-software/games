import type { ComparedPicture } from "@melodic-software/image-comparison";

interface Paints {
  readonly backdrop: string;
  readonly feathers: string;
  readonly beak: string;
  readonly bend: number;
}

const [width, height] = [720, 960];
const versions: Readonly<Record<string, Paints>> = {
  A: { backdrop: "#c9d6d3", feathers: "#4d6470", beak: "#e2a03a", bend: 0.2 },
  B: { backdrop: "#efe3c8", feathers: "#2f3c5c", beak: "#d8552f", bend: 0.6 },
  C: { backdrop: "#24333d", feathers: "#8fa8a6", beak: "#f0c65a", bend: 1 },
};

const fullTurn = 2 * Math.PI;
const legsWide = 12;
const neck = { wide: 44, lowerAcross: 400, upperAcross: 380, leastCurve: 40, curvePerBend: 130 };
const head = { x: 410, y: 180, halfWide: 52, halfHigh: 34 };
const eye = { x: 424, y: 172, radius: 8 };

function paintStork({ backdrop, feathers, beak, bend }: Paints): string {
  const canvas = document.createElement("canvas");
  Object.assign(canvas, { width, height });
  const pen = canvas.getContext("2d") as CanvasRenderingContext2D;
  const stroke = (color: string, wide: number, path: string): void => {
    pen.strokeStyle = color;
    pen.lineWidth = wide;
    pen.stroke(new Path2D(path));
  };
  pen.lineCap = "round";
  pen.lineJoin = "round";
  pen.fillStyle = backdrop;
  pen.fillRect(0, 0, width, height);
  const curve = neck.leastCurve + neck.curvePerBend * bend;
  stroke(feathers, legsWide, "M330 640V850l40 12M390 640V880l44 12");
  const [lower, upper] = [neck.lowerAcross + curve, neck.upperAcross - curve];
  stroke(feathers, neck.wide, `M400 480C${lower} 400 ${upper} 300 400 190`);
  pen.fillStyle = feathers;
  pen.fill(
    new Path2D("M470 470C520 560 420 690 300 680 210 670 150 740 120 760 130 600 260 420 470 470Z"),
  );
  pen.beginPath();
  pen.ellipse(head.x, head.y, head.halfWide, head.halfHigh, 0, 0, fullTurn);
  pen.fill();
  pen.fillStyle = beak;
  pen.fill(new Path2D("M448 160L620 196 446 204Z"));
  pen.fillStyle = backdrop;
  pen.beginPath();
  pen.arc(eye.x, eye.y, eye.radius, 0, fullTurn);
  pen.fill();
  return canvas.toDataURL();
}

/** The same bird three times, each a little different, painted here so that no file is needed. */
export const storks: readonly ComparedPicture[] = Object.entries(versions).map(
  ([name, paints]) => ({ name, address: paintStork(paints), width, height }),
);
