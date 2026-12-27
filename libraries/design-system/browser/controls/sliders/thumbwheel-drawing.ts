import { unitOf } from "../../theme/computed-style.ts";

/** Where a wheel stands now, how far it can go, and which ribs stand out. */
export interface Shown {
  readonly place: number;
  readonly first: number;
  readonly last: number;
  readonly words: string;
  readonly marks?: readonly { readonly at: number; readonly words?: string }[];
}
interface Drawn {
  readonly node: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  readonly ribsAcross: number;
  readonly shown: Shown;
}
interface Paper extends Drawn {
  readonly pen: CanvasRenderingContext2D;
  readonly width: number;
  readonly height: number;
  readonly unit: number;
  readonly color: (name: string) => string;
}

const roundTheWheel = [
  { at: 0, name: "wheel-edge" },
  { at: 0.16, name: "wheel-side" },
  { at: 0.38, name: "wheel-near" },
  { at: 0.5, name: "wheel-top" },
  { at: 0.62, name: "wheel-near" },
  { at: 0.84, name: "wheel-side" },
  { at: 1, name: "wheel-edge" },
];
const shadeOverTheRims = [
  { at: 0, name: "wheel-edge", strength: 0.8 },
  { at: 0.12, name: "wheel-edge", strength: 0 },
  { at: 0.18, name: "wheel-top", strength: 0.4 },
  { at: 0.3, name: "wheel-top", strength: 0 },
  { at: 0.82, name: "wheel-edge", strength: 0 },
  { at: 1, name: "wheel-edge", strength: 0.8 },
];
const unitsFromNeedle = 6;

/** Whether a word is far enough from the needle in the middle that none of its letters are hidden. */
export const isClearOfNeedle = ({
  x,
  wide,
  width,
  unit,
}: Pick<Paper, "width" | "unit"> & { readonly x: number; readonly wide: number }): boolean =>
  Math.abs(x - width / 2) >= wide / 2 + unitsFromNeedle * unit;

function placeOnWheel(at: number, { shown, ribsAcross, width }: Paper): number | undefined {
  const angle = ((at - shown.place) / ribsAcross) * 2;
  return Math.abs(angle) < Math.PI / 2 ? (width / 2) * (1 + Math.sin(angle)) : undefined;
}

function paintSurface({ pen, width, height, color }: Paper): void {
  const round = pen.createLinearGradient(0, 0, width, 0);
  for (const { at, name } of roundTheWheel) {
    round.addColorStop(at, color(name));
  }
  pen.fillStyle = round;
  pen.fillRect(0, 0, width, height);
}

function paintRibs(paper: Paper): void {
  const { pen, height, unit, color, ribsAcross, shown } = paper;
  const [rib, shine] = [color("wheel-rib"), color("wheel-top")];
  const inset = height * 0.2;
  const reach = Math.ceil((ribsAcross * Math.PI) / 4);
  for (let step = Math.ceil(shown.place - reach); step <= shown.place + reach; step += 1) {
    const x = placeOnWheel(step, paper);
    if (x !== undefined) {
      const isInside = step >= shown.first && step <= shown.last;
      const turned = Math.cos(((step - shown.place) / ribsAcross) * 2);
      const thick = Math.max(0.7, 2.4 * unit * turned);
      pen.globalAlpha = isInside ? 0.85 : 0.16;
      pen.fillStyle = rib;
      pen.fillRect(x - thick / 2, inset, thick, height - inset * 2);
      pen.globalAlpha *= 0.7;
      pen.fillStyle = shine;
      pen.fillRect(x + thick / 2, inset, thick * 0.4, height - inset * 2);
    }
  }
  pen.globalAlpha = 1;
}

function paintMark(paper: Paper, x: number, words = ""): void {
  const { pen, width, height, unit, color } = paper;
  const [rib, shine] = [color("wheel-rib"), color("wheel-top")];
  const isFar = Math.abs(x / width - 0.5) > 0.26;
  const wide = words ? pen.measureText(words).width + 8 * unit : 0;
  pen.fillStyle = isFar ? rib : shine;
  if (words && isClearOfNeedle({ x, wide, width, unit })) {
    pen.fillRect(x - wide / 2, height * 0.16, wide, height * 0.68);
    pen.fillStyle = isFar ? shine : rib;
    pen.fillText(words, x, height * 0.52);
  } else {
    pen.fillRect(x - 2.5 * unit, height * 0.1, 5 * unit, height * 0.8);
  }
}

function paintMarks(paper: Paper): void {
  const { pen, width, unit, color, shown } = paper;
  pen.font = `680 ${12 * unit}px ${color("words")}`;
  pen.textAlign = "center";
  pen.textBaseline = "middle";
  for (const { at, words } of shown.marks ?? []) {
    const x = placeOnWheel(at, paper);
    if (x !== undefined && x >= width * 0.06 && x <= width * 0.94) {
      paintMark(paper, x, words);
    }
  }
}

function paintRims({ pen, width, height, color }: Paper): void {
  const rims = pen.createLinearGradient(0, 0, 0, height);
  for (const { at, name, strength } of shadeOverTheRims) {
    rims.addColorStop(at, `color-mix(in srgb, ${color(name)} ${strength * 100}%, transparent)`);
  }
  pen.fillStyle = rims;
  pen.fillRect(0, 0, width, height);
}

export function paintWheel(drawn: Drawn): void {
  const { node, canvas } = drawn;
  const { clientWidth: width, clientHeight: height } = canvas;
  const pen = canvas.getContext("2d");
  if (!pen || !width) {
    return;
  }
  const sharp = Math.min(3, devicePixelRatio);
  canvas.width = Math.round(width * sharp);
  canvas.height = Math.round(height * sharp);
  pen.scale(sharp, sharp);
  const look = getComputedStyle(node);
  const color = (name: string): string => look.getPropertyValue(`--${name}`).trim();
  const paper: Paper = { ...drawn, pen, width, height, unit: unitOf(node) / 16, color };
  paintSurface(paper);
  paintRibs(paper);
  paintMarks(paper);
  paintRims(paper);
}
