import { bank, type Frog, type Leaf, size } from "./rules.ts";

/** What a round of questions can change. */
export interface Look {
  readonly water: "flat" | "ripples" | "glints";
  readonly frog: "moss" | "orange" | "spotted";
  readonly time: "noon" | "dusk";
}
export interface Scene {
  readonly time: number;
  readonly leaves: readonly Leaf[];
  readonly frog: Frog;
}

const whole = 2 * Math.PI;
const light = {
  noon: { deep: "#1f7f8f", shallow: "#36a3a6", bank: "#7fa544", shine: "#e9fff8", dim: "#0000" },
  dusk: {
    deep: "#3b3f74",
    shallow: "#8a5d86",
    bank: "#586a48",
    shine: "#ffd9a8",
    dim: "#2a174033",
  },
} as const;
const frogs = {
  moss: { skin: "#7ed348", shade: "#4d9a2c" },
  orange: { skin: "#ff8a3c", shade: "#c9561a" },
  spotted: { skin: "#f4df58", shade: "#3b3a2c" },
} as const;

const noise = { stretch: 127.1, spread: 43758.5453 };
const seeds = { glintDown: 400, glintPace: 800, glintWidth: 90, bladeAcross: 5, bladeTop: 9 };

const ripples = {
  perLeaf: 3,
  perSecond: 0.22,
  gap: 8,
  reach: 70,
  flatness: 0.86,
  opacity: 0.55,
  thickness: 5,
  thinning: 3,
};
const glints = {
  count: 150,
  drift: 24,
  opacity: 0.85,
  narrowest: 10,
  widening: 22,
  height: 2.6,
};
const tufts = { count: 54, apart: 30, smallest: 14, growth: 16, width: 1.3, height: 0.7 };
const blades = { count: 70, fromEdge: 18, bareGround: 50, width: 4, height: 16 };
const pad = {
  flatness: 0.88,
  notch: 0.42,
  firstTurn: 0.4,
  turnPerRow: 1.7,
  shadow: { across: 6, down: 12 },
  sections: 7,
  veinThickness: 3,
  veinLength: 0.8,
};
const splashes = {
  thickness: 7,
  rings: [1, 0.6],
  reach: { across: 130, down: 104 },
  smallest: { across: 12, down: 9 },
};
const topOfHop = { height: 30, growth: 0.35, shadowDrop: 44 };
const shadowBelowFrog = 14;
const hindLegs = {
  across: 28,
  down: 20,
  stretch: 26,
  width: 11,
  length: 25,
  lengthening: 12,
  turn: 0.7,
};
const frontLegs = { across: 27, down: -16, stretch: 12, radius: [8, 17], turn: -0.9 } as const;
const eyes = { across: 14, down: -26, pupilDown: -29, shineDown: -31, shineShift: 2 };
const spots = [
  { at: [-10, 8], radius: 7 },
  { at: [9, 17], radius: 6 },
  { at: [8, -3], radius: 5 },
  { at: [-6, 26], radius: 4 },
] as const;

type Brush = CanvasRenderingContext2D;
interface Oval {
  readonly at: readonly [number, number];
  readonly radius: readonly [number, number];
  readonly turn?: number;
}
function oval(brush: Brush, { at, radius, turn = 0 }: Oval): void {
  brush.beginPath();
  brush.ellipse(...at, ...radius, turn, 0, whole);
}
const chance = (seed: number): number => {
  const wild = Math.sin(seed * noise.stretch) * noise.spread;
  return wild - Math.floor(wild);
};

const middle = 0.5;

function paintWater(brush: Brush, { time }: Look): void {
  const water = brush.createLinearGradient(0, bank, 0, size.height - bank);
  water.addColorStop(0, light[time].shallow);
  water.addColorStop(middle, light[time].deep);
  water.addColorStop(1, light[time].shallow);
  brush.fillStyle = water;
  brush.fillRect(0, 0, size.width, size.height);
}

function paintRipples(brush: Brush, { time, leaves }: Scene, shine: string): void {
  brush.strokeStyle = shine;
  for (const [index, { across, down, radius }] of leaves.entries()) {
    for (let ring = 0; ring < ripples.perLeaf; ring += 1) {
      const share = (time * ripples.perSecond + ring / ripples.perLeaf + chance(index)) % 1;
      const wide = radius + ripples.gap + share * ripples.reach;
      brush.globalAlpha = ripples.opacity * (1 - share);
      brush.lineWidth = ripples.thickness - ripples.thinning * share;
      oval(brush, { at: [across, down], radius: [wide, wide * ripples.flatness] });
      brush.stroke();
    }
  }
  brush.globalAlpha = 1;
}

function paintGlints(brush: Brush, { time }: Scene, shine: string): void {
  brush.fillStyle = shine;
  for (let glint = 0; glint < glints.count; glint += 1) {
    const across = (chance(glint) * size.width + time * glints.drift) % size.width;
    const down = bank + chance(glint + seeds.glintDown) * (size.height - 2 * bank);
    const bright = Math.max(0, Math.sin(time * (1 + chance(glint + seeds.glintPace)) * 2 + glint));
    brush.globalAlpha = glints.opacity * bright;
    const wide = glints.narrowest + glints.widening * chance(glint + seeds.glintWidth);
    oval(brush, { at: [across, down], radius: [wide, glints.height] });
    brush.fill();
  }
  brush.globalAlpha = 1;
}

function paintBanks(brush: Brush, { time }: Look): void {
  for (const [top, edge] of [
    [0, bank],
    [size.height - bank, size.height - bank],
  ] as const) {
    brush.fillStyle = light[time].bank;
    brush.fillRect(0, top, size.width, bank);
    for (let tuft = 0; tuft < tufts.count; tuft += 1) {
      const radius = tufts.smallest + tufts.growth * chance(tuft + top);
      oval(brush, {
        at: [tuft * tufts.apart, edge],
        radius: [radius * tufts.width, radius * tufts.height],
      });
      brush.fill();
    }
    brush.fillStyle = "#ffffff30";
    for (let blade = 0; blade < blades.count; blade += 1) {
      const across = chance(blade + top + seeds.bladeAcross) * size.width;
      const down =
        top + blades.fromEdge + chance(blade + seeds.bladeTop) * (bank - blades.bareGround);
      brush.fillRect(across, down, blades.width, blades.height);
    }
  }
}

function paintLeaf(brush: Brush, { across, down, radius, row }: Leaf): void {
  const notch = row * pad.turnPerRow + pad.firstTurn;
  const high = radius * pad.flatness;
  brush.fillStyle = "#00283a55";
  oval(brush, { at: [across + pad.shadow.across, down + pad.shadow.down], radius: [radius, high] });
  brush.fill();
  brush.fillStyle = row % 2 === 0 ? "#3f8f3d" : "#4fa045";
  brush.beginPath();
  brush.moveTo(across, down);
  brush.ellipse(across, down, radius, high, 0, notch, notch + whole - pad.notch);
  brush.closePath();
  brush.fill();
  brush.strokeStyle = "#bfe59a70";
  brush.lineWidth = pad.veinThickness;
  for (let vein = 1; vein < pad.sections; vein += 1) {
    const turn = notch + (vein * (whole - pad.notch)) / pad.sections;
    brush.beginPath();
    brush.moveTo(across, down);
    brush.lineTo(
      across + Math.cos(turn) * radius * pad.veinLength,
      down + Math.sin(turn) * radius * pad.flatness * pad.veinLength,
    );
    brush.stroke();
  }
}

function paintSplash(brush: Brush, { across, down, splash }: Frog, shine: string): void {
  brush.strokeStyle = shine;
  brush.lineWidth = splashes.thickness * (1 - splash) + 1;
  const { reach, smallest } = splashes;
  for (const ring of splashes.rings) {
    oval(brush, {
      at: [across, down],
      radius: [
        reach.across * splash * ring + smallest.across,
        reach.down * splash * ring + smallest.down,
      ],
    });
    brush.stroke();
  }
}

function paintFrog(brush: Brush, frog: Frog, look: Look): void {
  const { skin, shade } = frogs[look.frog];
  const lift = Math.sin(frog.hop * Math.PI);
  brush.fillStyle = "#00283a50";
  oval(brush, {
    at: [frog.across, frog.down + shadowBelowFrog + topOfHop.shadowDrop * lift],
    radius: [36, 26],
  });
  brush.fill();
  brush.save();
  brush.translate(frog.across, frog.down - topOfHop.height * lift);
  brush.scale(1 + topOfHop.growth * lift, 1 + topOfHop.growth * lift);
  brush.fillStyle = shade;
  for (const side of [-1, 1]) {
    oval(brush, {
      at: [side * hindLegs.across, hindLegs.down + hindLegs.stretch * lift],
      radius: [hindLegs.width, hindLegs.length + hindLegs.lengthening * lift],
      turn: side * hindLegs.turn,
    });
    brush.fill();
    oval(brush, {
      at: [side * frontLegs.across, frontLegs.down - frontLegs.stretch * lift],
      radius: frontLegs.radius,
      turn: side * frontLegs.turn,
    });
    brush.fill();
  }
  brush.fillStyle = skin;
  oval(brush, { at: [0, 4], radius: [27, 35] });
  brush.fill();
  if (look.frog === "spotted") {
    brush.fillStyle = shade;
    for (const { at, radius } of spots) {
      oval(brush, { at, radius: [radius, radius] });
      brush.fill();
    }
  }
  for (const side of [-1, 1]) {
    brush.fillStyle = skin;
    oval(brush, { at: [side * eyes.across, eyes.down], radius: [11, 11] });
    brush.fill();
    brush.fillStyle = "#1c2413";
    oval(brush, { at: [side * eyes.across, eyes.pupilDown], radius: [5.5, 5.5] });
    brush.fill();
    brush.fillStyle = "#ffffff";
    oval(brush, { at: [side * eyes.across - eyes.shineShift, eyes.shineDown], radius: [2, 2] });
    brush.fill();
  }
  brush.restore();
}

export function paint(brush: Brush, scene: Scene, look: Look): void {
  const { shine, dim } = light[look.time];
  paintWater(brush, look);
  if (look.water === "ripples") {
    paintRipples(brush, scene, shine);
  } else if (look.water === "glints") {
    paintGlints(brush, scene, shine);
  }
  paintBanks(brush, look);
  for (const leaf of scene.leaves) {
    paintLeaf(brush, leaf);
  }
  if (scene.frog.splash > 0) {
    paintSplash(brush, scene.frog, shine);
  } else {
    paintFrog(brush, scene.frog, look);
  }
  brush.fillStyle = dim;
  brush.fillRect(0, 0, size.width, size.height);
}
