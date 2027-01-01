export interface Arrival {
  readonly bearing: number;
  readonly seconds: number;
}

export interface DirectionArc {
  readonly radius: number;
  readonly startAngle: number;
  readonly endAngle: number;
  readonly opacity: number;
}

export interface ArcSettings {
  readonly horizonSeconds: number;
  readonly fadeInSeconds: number;
  readonly radiusAtArrival: number;
  readonly radiusAtHorizon: number;
  readonly sweepAtArrival: number;
  readonly sweepAtHorizon: number;
}

export const defaultArcSettings: ArcSettings = {
  horizonSeconds: 1.6,
  fadeInSeconds: 0.5,
  radiusAtArrival: 58,
  radiusAtHorizon: 298,
  sweepAtArrival: 1.24,
  sweepAtHorizon: 0.4,
};

const ANGLE_OF_STRAIGHT_AHEAD = -Math.PI / 2;
const clampToShare = (value: number): number => Math.min(1, Math.max(0, value));
const interpolate = (from: number, to: number, share: number): number => from + (to - from) * share;

export function directionArcFor(
  { bearing, seconds }: Arrival,
  settings: ArcSettings = defaultArcSettings,
): DirectionArc {
  const distance = clampToShare(seconds / settings.horizonSeconds);
  const middle = bearing + ANGLE_OF_STRAIGHT_AHEAD;
  const halfSweep = interpolate(settings.sweepAtArrival, settings.sweepAtHorizon, distance) / 2;
  return {
    radius: interpolate(settings.radiusAtArrival, settings.radiusAtHorizon, distance),
    startAngle: middle - halfSweep,
    endAngle: middle + halfSweep,
    opacity: clampToShare((settings.horizonSeconds - seconds) / settings.fadeInSeconds),
  };
}
