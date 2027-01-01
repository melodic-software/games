export interface ImpulseChannel {
  readonly peak: number;
  readonly decayRate: number;
}

export interface ImpulseOffset {
  readonly pitchRadians: number;
  readonly heightMeters: number;
  readonly fieldOfViewDegrees: number;
}

export type ImpulseSettings = Readonly<Record<keyof ImpulseOffset, ImpulseChannel>>;

export interface Impulse {
  readonly pitch?: number;
  readonly height?: number;
  readonly fieldOfView?: number;
}

export const startingImpulse: ImpulseSettings = {
  pitchRadians: { peak: 0.03, decayRate: 9 },
  heightMeters: { peak: 0.22, decayRate: 10 },
  fieldOfViewDegrees: { peak: 7, decayRate: 6 },
};

export class CameraImpulse {
  readonly #settings: ImpulseSettings;
  #pitch = 0;
  #height = 0;
  #fieldOfView = 0;

  constructor(settings: ImpulseSettings) {
    this.#settings = settings;
  }

  apply({ pitch = 0, height = 0, fieldOfView = 0 }: Impulse): void {
    this.#pitch += pitch;
    this.#height += height;
    this.#fieldOfView += fieldOfView;
  }

  advance(seconds: number): void {
    const { pitchRadians, heightMeters, fieldOfViewDegrees } = this.#settings;
    this.#pitch *= Math.exp(-pitchRadians.decayRate * seconds);
    this.#height *= Math.exp(-heightMeters.decayRate * seconds);
    this.#fieldOfView *= Math.exp(-fieldOfViewDegrees.decayRate * seconds);
  }

  offset(motionScale: number): ImpulseOffset {
    const { pitchRadians, heightMeters, fieldOfViewDegrees } = this.#settings;
    return {
      pitchRadians: this.#pitch * pitchRadians.peak * motionScale,
      heightMeters: this.#height * heightMeters.peak * motionScale,
      fieldOfViewDegrees: this.#fieldOfView * fieldOfViewDegrees.peak * motionScale,
    };
  }

  reset(): void {
    this.#pitch = 0;
    this.#height = 0;
    this.#fieldOfView = 0;
  }
}
