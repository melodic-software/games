import type { Trigonometry } from "./trigonometry.ts";
import {
  linearCombination,
  norm,
  normalize,
  tangentPart,
  type UnitVector3,
  type UnitVector4,
  unitTangent,
} from "./vector.ts";

const smallestAngleWithDirection = 1e-12;

export interface Geodesic {
  readonly position: UnitVector4;
  readonly direction: UnitVector4;
}

export function geodesicDistance(
  from: UnitVector4,
  to: UnitVector4,
  radius: number,
  { atan2 }: Trigonometry = Math,
): number {
  const [start, end] = [normalize(from), normalize(to)];
  const chord = norm(linearCombination(end, 1, start, -1));
  const chordToAntipode = norm(linearCombination(end, 1, start, 1));
  return 2 * atan2(chord, chordToAntipode) * radius;
}

export function geodesicThrough(from: UnitVector4, to: UnitVector4): Geodesic | undefined {
  const [position, end] = [normalize(from), normalize(to)];
  return norm(tangentPart(position, end)) < smallestAngleWithDirection
    ? undefined
    : { position, direction: unitTangent(position, end) };
}

export function advance(
  { position, direction }: Geodesic,
  distance: number,
  radius: number,
  { sin, cos }: Trigonometry = Math,
): Geodesic {
  const sine = sin(distance / radius);
  const cosine = cos(distance / radius);
  const arrival = normalize(linearCombination(position, cosine, direction, sine));
  return {
    position: arrival,
    direction: unitTangent(arrival, linearCombination(direction, cosine, position, -sine)),
  };
}

export function aboveGreatSphere(
  [x, y, z]: UnitVector3,
  altitude: number,
  radius: number,
  { sin, cos }: Trigonometry = Math,
): UnitVector4 {
  const cosine = cos(altitude / radius);
  return [x * cosine, y * cosine, z * cosine, sin(altitude / radius)];
}
