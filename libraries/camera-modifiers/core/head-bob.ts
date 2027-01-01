export interface HeadBobSettings {
  readonly amplitudeMeters: number;
  readonly stepLengthMeters: number;
  readonly fullAmplitudeSpeed: number;
}

export interface Gait {
  readonly walkedMeters: number;
  readonly groundSpeed: number;
}

export const startingHeadBob: HeadBobSettings = {
  amplitudeMeters: 0.045,
  stepLengthMeters: 1.2,
  fullAmplitudeSpeed: 5,
};

export function headBobMeters(
  { walkedMeters, groundSpeed }: Gait,
  settings: HeadBobSettings,
  motionScale: number,
): number {
  const { amplitudeMeters, stepLengthMeters, fullAmplitudeSpeed } = settings;
  const effort = groundSpeed === 0 ? 0 : Math.min(1, groundSpeed / fullAmplitudeSpeed);
  const lift = Math.abs(Math.sin((Math.PI * walkedMeters) / stepLengthMeters));
  return lift * amplitudeMeters * effort * motionScale;
}
