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
  const out = 40 + 130 * bend;
  stroke(feathers, 12, "M330 640V850l40 12M390 640V880l44 12");
  stroke(feathers, 44, `M400 480C${400 + out} 400 ${380 - out} 300 400 190`);
  pen.fillStyle = feathers;
  pen.fill(
    new Path2D("M470 470C520 560 420 690 300 680 210 670 150 740 120 760 130 600 260 420 470 470Z"),
  );
  pen.beginPath();
  pen.ellipse(410, 180, 52, 34, 0, 0, 7);
  pen.fill();
  pen.fillStyle = beak;
  pen.fill(new Path2D("M448 160L620 196 446 204Z"));
  pen.fillStyle = backdrop;
  pen.beginPath();
  pen.arc(424, 172, 8, 0, 7);
  pen.fill();
  return canvas.toDataURL();
}

/** The same bird three times, each a little different, painted here so that no file is needed. */
export const storks: readonly ComparedPicture[] = Object.entries(versions).map(
  ([name, paints]) => ({ name, address: paintStork(paints), width, height }),
);
