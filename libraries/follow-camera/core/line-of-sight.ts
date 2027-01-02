export type Point = readonly [x: number, y: number, z: number];
export type SampleHeight = (x: number, z: number) => number;

interface Sight {
  readonly from: Point;
  readonly to: Point;
  readonly heightAt: SampleHeight;
  readonly clearanceMeters: number;
  readonly sampleSpacingMeters: number;
}

export function riseToClear(sight: Sight): number {
  const { from, to, heightAt, clearanceMeters, sampleSpacingMeters } = sight;
  const [dx, dy, dz] = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  const samples = Math.max(1, Math.ceil(Math.hypot(dx, dz) / sampleSpacingMeters));
  let rise = 0;
  for (let sample = 0; sample < samples; sample += 1) {
    const fraction = sample / samples;
    const ground = heightAt(from[0] + dx * fraction, from[2] + dz * fraction);
    const sightHeight = from[1] + dy * fraction;
    rise = Math.max(rise, (ground - sightHeight) / (1 - fraction) + clearanceMeters);
  }
  return rise;
}
