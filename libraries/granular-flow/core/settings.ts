export interface GranularSettings {
  readonly gravity: number;
  readonly staticFriction: number;
  readonly kineticFriction: number;
  readonly weakenedFriction: number;
  readonly weakeningSpeed: number;
  readonly turbulentFriction: number;
  readonly entrainmentRate: number;
  readonly minimumDepth: number;
}

export const startingGranularSettings: GranularSettings = {
  gravity: 9.81,
  staticFriction: 0.7,
  kineticFriction: 0.6,
  weakenedFriction: 0.4,
  weakeningSpeed: 4,
  turbulentFriction: 1000,
  entrainmentRate: 0.02,
  minimumDepth: 0.005,
};

export const restingSlopeOf = (
  { kineticFriction, minimumDepth }: GranularSettings,
  cellSize: number,
): number => kineticFriction + minimumDepth / cellSize;

export function requireValid(settings: GranularSettings, cellSize: number): void {
  const { staticFriction, kineticFriction, weakenedFriction } = settings;
  for (const [name, value] of Object.entries(settings)) {
    if (!(Number.isFinite(value) && value >= 0)) {
      throw new RangeError(`${name} is ${value}, not zero or more.`);
    }
  }
  for (const name of ["gravity", "weakeningSpeed", "turbulentFriction", "minimumDepth"] as const) {
    if (settings[name] === 0) {
      throw new RangeError(`${name} is zero.`);
    }
  }
  if (!(staticFriction >= kineticFriction && kineticFriction >= weakenedFriction)) {
    throw new RangeError("Friction at rest is the highest, and friction at full speed the lowest.");
  }
  if (restingSlopeOf(settings, cellSize) > staticFriction) {
    const deepest = (staticFriction - kineticFriction) * cellSize;
    throw new RangeError(
      `For this friction and cells of ${cellSize}, minimumDepth can be at most ${deepest}.`,
    );
  }
}
