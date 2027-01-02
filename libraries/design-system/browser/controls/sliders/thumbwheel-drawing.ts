import { percentOf } from "../../scale.ts";
import { unitOf } from "../../theme/computed-style.ts";

/** Where a thumbwheel stands now, how far it can go, and which ribs stand out. */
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

const roundTheThumbwheel = [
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
const drawnPixelsPerUnit = 16;
const mostDotsPerPixel = 3;
const unitsFromNeedle = 6;
const quarterTurn = Math.PI / 2;

const ribs = {
  inset: 0.2,
  units: 2.4,
  thinnestPixels: 0.7,
  strength: { inside: 0.85, outside: 0.16 },
  shine: { width: 0.4, strength: 0.7 },
};
const marks = {
  letterUnits: 12,
  letterMiddle: 0.52,
  plate: { top: 0.16, height: 0.68, unitsAroundWords: 8 },
  line: { top: 0.1, height: 0.8, units: 5 },
  farFromMiddle: 0.26,
  first: 0.06,
  last: 0.94,
};

/** Whether a word is far enough from the needle in the middle that none of its letters are hidden. */
export const isClearOfNeedle = ({
  x,
  wide,
  width,
  unit,
}: Pick<Paper, "width" | "unit"> & { readonly x: number; readonly wide: number }): boolean =>
  Math.abs(x - width / 2) >= wide / 2 + unitsFromNeedle * unit;

const angleOf = (at: number, { shown, ribsAcross }: Paper): number =>
  ((at - shown.place) / ribsAcross) * 2;

function placeOnThumbwheel(at: number, paper: Paper): number | undefined {
  const angle = angleOf(at, paper);
  return Math.abs(angle) < quarterTurn ? (paper.width / 2) * (1 + Math.sin(angle)) : undefined;
}

function paintSurface({ pen, width, height, color }: Paper): void {
  const round = pen.createLinearGradient(0, 0, width, 0);
  for (const { at, name } of roundTheThumbwheel) {
    round.addColorStop(at, color(name));
  }
  pen.fillStyle = round;
  pen.fillRect(0, 0, width, height);
}

function paintRibs(paper: Paper): void {
  const { pen, height, unit, color, ribsAcross, shown } = paper;
  const [rib, shine] = [color("wheel-rib"), color("wheel-top")];
  const inset = height * ribs.inset;
  const reach = Math.ceil((ribsAcross * quarterTurn) / 2);
  for (let step = Math.ceil(shown.place - reach); step <= shown.place + reach; step += 1) {
    const x = placeOnThumbwheel(step, paper);
    if (x !== undefined) {
      const isInside = step >= shown.first && step <= shown.last;
      const turned = Math.cos(angleOf(step, paper));
      const thick = Math.max(ribs.thinnestPixels, ribs.units * unit * turned);
      pen.globalAlpha = isInside ? ribs.strength.inside : ribs.strength.outside;
      pen.fillStyle = rib;
      pen.fillRect(x - thick / 2, inset, thick, height - inset * 2);
      pen.globalAlpha *= ribs.shine.strength;
      pen.fillStyle = shine;
      pen.fillRect(x + thick / 2, inset, thick * ribs.shine.width, height - inset * 2);
    }
  }
  pen.globalAlpha = 1;
}

function paintMark(paper: Paper, x: number, words = ""): void {
  const { pen, width, height, unit, color } = paper;
  const { plate, line, letterMiddle, farFromMiddle } = marks;
  const [rib, shine] = [color("wheel-rib"), color("wheel-top")];
  const isFar = Math.abs(x / width - 0.5) > farFromMiddle;
  const wide = words ? pen.measureText(words).width + plate.unitsAroundWords * unit : 0;
  pen.fillStyle = isFar ? rib : shine;
  if (words && isClearOfNeedle({ x, wide, width, unit })) {
    pen.fillRect(x - wide / 2, height * plate.top, wide, height * plate.height);
    pen.fillStyle = isFar ? shine : rib;
    pen.fillText(words, x, height * letterMiddle);
  } else {
    const thick = line.units * unit;
    pen.fillRect(x - thick / 2, height * line.top, thick, height * line.height);
  }
}

function paintMarks(paper: Paper): void {
  const { pen, width, unit, color, shown } = paper;
  pen.font = `680 ${marks.letterUnits * unit}px ${color("words")}`;
  pen.textAlign = "center";
  pen.textBaseline = "middle";
  for (const { at, words } of shown.marks ?? []) {
    const x = placeOnThumbwheel(at, paper);
    if (x !== undefined && x >= width * marks.first && x <= width * marks.last) {
      paintMark(paper, x, words);
    }
  }
}

function paintRims({ pen, width, height, color }: Paper): void {
  const rims = pen.createLinearGradient(0, 0, 0, height);
  for (const { at, name, strength } of shadeOverTheRims) {
    rims.addColorStop(at, `color-mix(in srgb, ${color(name)} ${percentOf(strength)}, transparent)`);
  }
  pen.fillStyle = rims;
  pen.fillRect(0, 0, width, height);
}

export function paintThumbwheel(drawn: Drawn): void {
  const { node, canvas } = drawn;
  const { clientWidth: width, clientHeight: height } = canvas;
  const pen = canvas.getContext("2d");
  if (!pen || !width) {
    return;
  }
  const sharp = Math.min(mostDotsPerPixel, devicePixelRatio);
  canvas.width = Math.round(width * sharp);
  canvas.height = Math.round(height * sharp);
  pen.scale(sharp, sharp);
  const look = getComputedStyle(node);
  const color = (name: string): string => look.getPropertyValue(`--${name}`).trim();
  const paper: Paper = {
    ...drawn,
    pen,
    width,
    height,
    unit: unitOf(node) / drawnPixelsPerUnit,
    color,
  };
  paintSurface(paper);
  paintRibs(paper);
  paintMarks(paper);
  paintRims(paper);
}
