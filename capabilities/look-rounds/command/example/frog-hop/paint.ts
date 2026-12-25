import { bank, type Frog, type Leaf, size } from "./stream.ts";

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
  const wild = Math.sin(seed * 127.1) * 43758.5453;
  return wild - Math.floor(wild);
};

function paintWater(brush: Brush, { time }: Look): void {
  const water = brush.createLinearGradient(0, bank, 0, size.height - bank);
  water.addColorStop(0, light[time].shallow);
  water.addColorStop(0.5, light[time].deep);
  water.addColorStop(1, light[time].shallow);
  brush.fillStyle = water;
  brush.fillRect(0, 0, size.width, size.height);
}

function paintRipples(brush: Brush, { time, leaves }: Scene, shine: string): void {
  brush.strokeStyle = shine;
  for (const [index, { across, down, radius }] of leaves.entries()) {
    for (const ring of [0, 1, 2]) {
      const share = (time * 0.22 + ring / 3 + chance(index)) % 1;
      const wide = radius + 8 + share * 70;
      brush.globalAlpha = 0.55 * (1 - share);
      brush.lineWidth = 5 - 3 * share;
      oval(brush, { at: [across, down], radius: [wide, wide * 0.86] });
      brush.stroke();
    }
  }
  brush.globalAlpha = 1;
}

function paintGlints(brush: Brush, { time }: Scene, shine: string): void {
  brush.fillStyle = shine;
  for (let glint = 0; glint < 150; glint += 1) {
    const across = (chance(glint) * size.width + time * 24) % size.width;
    const down = bank + chance(glint + 400) * (size.height - 2 * bank);
    const bright = Math.max(0, Math.sin(time * (1 + chance(glint + 800)) * 2 + glint));
    brush.globalAlpha = 0.85 * bright;
    oval(brush, { at: [across, down], radius: [10 + 22 * chance(glint + 90), 2.6] });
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
    for (let tuft = 0; tuft < 54; tuft += 1) {
      const radius = 14 + 16 * chance(tuft + top);
      oval(brush, { at: [tuft * 30, edge], radius: [radius * 1.3, radius * 0.7] });
      brush.fill();
    }
    brush.fillStyle = "#ffffff30";
    for (let blade = 0; blade < 70; blade += 1) {
      const across = chance(blade + top + 5) * size.width;
      brush.fillRect(across, top + 18 + chance(blade + 9) * (bank - 50), 4, 16);
    }
  }
}

function paintLeaf(brush: Brush, { across, down, radius, row }: Leaf): void {
  const notch = row * 1.7 + 0.4;
  brush.fillStyle = "#00283a55";
  oval(brush, { at: [across + 6, down + 12], radius: [radius, radius * 0.88] });
  brush.fill();
  brush.fillStyle = row % 2 === 0 ? "#3f8f3d" : "#4fa045";
  brush.beginPath();
  brush.moveTo(across, down);
  brush.ellipse(across, down, radius, radius * 0.88, 0, notch, notch + whole - 0.42);
  brush.closePath();
  brush.fill();
  brush.strokeStyle = "#bfe59a70";
  brush.lineWidth = 3;
  for (let vein = 1; vein < 7; vein += 1) {
    const turn = notch + (vein * (whole - 0.42)) / 7;
    brush.beginPath();
    brush.moveTo(across, down);
    brush.lineTo(
      across + Math.cos(turn) * radius * 0.8,
      down + Math.sin(turn) * radius * 0.88 * 0.8,
    );
    brush.stroke();
  }
}

function paintSplash(brush: Brush, { across, down, splash }: Frog, shine: string): void {
  brush.strokeStyle = shine;
  brush.lineWidth = 7 * (1 - splash) + 1;
  for (const ring of [1, 0.6]) {
    oval(brush, {
      at: [across, down],
      radius: [130 * splash * ring + 12, 104 * splash * ring + 9],
    });
    brush.stroke();
  }
}

function paintFrog(brush: Brush, frog: Frog, look: Look): void {
  const { skin, shade } = frogs[look.frog];
  const lift = Math.sin(frog.hop * Math.PI);
  brush.fillStyle = "#00283a50";
  oval(brush, { at: [frog.across, frog.down + 14 + 44 * lift], radius: [36, 26] });
  brush.fill();
  brush.save();
  brush.translate(frog.across, frog.down - 30 * lift);
  brush.scale(1 + 0.35 * lift, 1 + 0.35 * lift);
  brush.fillStyle = shade;
  for (const side of [-1, 1]) {
    oval(brush, {
      at: [side * 28, 20 + 26 * lift],
      radius: [11, 25 + 12 * lift],
      turn: side * 0.7,
    });
    brush.fill();
    oval(brush, { at: [side * 27, -16 - 12 * lift], radius: [8, 17], turn: side * -0.9 });
    brush.fill();
  }
  brush.fillStyle = skin;
  oval(brush, { at: [0, 4], radius: [27, 35] });
  brush.fill();
  if (look.frog === "spotted") {
    brush.fillStyle = shade;
    for (const [across, down, radius] of [
      [-10, 8, 7],
      [9, 17, 6],
      [8, -3, 5],
      [-6, 26, 4],
    ] as const) {
      oval(brush, { at: [across, down], radius: [radius, radius] });
      brush.fill();
    }
  }
  for (const side of [-1, 1]) {
    brush.fillStyle = skin;
    oval(brush, { at: [side * 14, -26], radius: [11, 11] });
    brush.fill();
    brush.fillStyle = "#1c2413";
    oval(brush, { at: [side * 14, -29], radius: [5.5, 5.5] });
    brush.fill();
    brush.fillStyle = "#ffffff";
    oval(brush, { at: [side * 14 - 2, -31], radius: [2, 2] });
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
