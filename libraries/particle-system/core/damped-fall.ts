export interface Forces {
  readonly gravity: number;
  readonly drag: number;
}

export interface DampedFall {
  readonly velocityKept: number;
  readonly secondsOfTravel: number;
  readonly speedGained: number;
  readonly heightLost: number;
}

const leastDecayWithStableQuotient = 1e-4;

export function dampedFall({ gravity, drag }: Forces, seconds: number): DampedFall {
  const decay = drag * seconds;
  const secondsOfTravel = decay > 0 ? -Math.expm1(-decay) / drag : seconds;
  return {
    velocityKept: Math.exp(-decay),
    secondsOfTravel,
    speedGained: gravity * secondsOfTravel,
    heightLost:
      gravity *
      (decay > leastDecayWithStableQuotient
        ? (seconds - secondsOfTravel) / drag
        : (seconds * seconds) / 2),
  };
}
