export interface ShakeSettings {
  readonly translationMeters: number;
  readonly pitchRadians: number;
  readonly rollRadians: number;
  readonly frequencyHertz: number;
  readonly attackRate: number;
  readonly decayRate: number;
}

export interface ShakeOffset {
  readonly translationMeters: readonly [x: number, y: number, z: number];
  readonly pitchRadians: number;
  readonly rollRadians: number;
}

export const startingShake: ShakeSettings = {
  translationMeters: 0.22,
  pitchRadians: 0.03,
  rollRadians: 0.035,
  frequencyHertz: 6.5,
  attackRate: 10,
  decayRate: 7,
};

interface Oscillator {
  readonly frequencyRatio: number;
  readonly phase: number;
}

const SECOND_SINE = { frequencyRatio: 0.61, phaseRatio: 2.3 };
const OSCILLATORS = {
  x: { frequencyRatio: 1, phase: 0 },
  y: { frequencyRatio: 1.15, phase: 2 },
  z: { frequencyRatio: 0.9, phase: 4 },
  pitch: { frequencyRatio: 1.49, phase: 1 },
  roll: { frequencyRatio: 1.27, phase: 3 },
};

const clampToUnit = (value: number): number => Math.min(1, Math.max(0, value));

export class CameraShake {
  readonly #settings: ShakeSettings;
  #trauma = 0;
  #seconds = 0;

  constructor(settings: ShakeSettings) {
    this.#settings = settings;
  }

  raiseTrauma(level: number): void {
    this.#trauma = Math.max(this.#trauma, clampToUnit(level));
  }

  advance(seconds: number, sustainedTrauma = 0): void {
    const sustained = clampToUnit(sustainedTrauma);
    const { attackRate, decayRate } = this.#settings;
    const rate = sustained > this.#trauma ? attackRate : decayRate;
    this.#trauma = sustained + (this.#trauma - sustained) * Math.exp(-rate * seconds);
    this.#seconds += seconds;
  }

  offset(motionScale: number): ShakeOffset {
    const { translationMeters, pitchRadians, rollRadians } = this.#settings;
    const strength = this.#trauma * this.#trauma * motionScale;
    const sway = (oscillator: Oscillator, amplitude: number): number =>
      this.#oscillate(oscillator) * amplitude * strength;
    return {
      translationMeters: [
        sway(OSCILLATORS.x, translationMeters),
        sway(OSCILLATORS.y, translationMeters),
        sway(OSCILLATORS.z, translationMeters),
      ],
      pitchRadians: sway(OSCILLATORS.pitch, pitchRadians),
      rollRadians: sway(OSCILLATORS.roll, rollRadians),
    };
  }

  reset(): void {
    this.#trauma = 0;
    this.#seconds = 0;
  }

  #oscillate({ frequencyRatio, phase }: Oscillator): number {
    const angle = 2 * Math.PI * this.#settings.frequencyHertz * frequencyRatio * this.#seconds;
    return (
      Math.sin(angle + phase) *
      Math.sin(angle * SECOND_SINE.frequencyRatio + phase * SECOND_SINE.phaseRatio)
    );
  }
}
