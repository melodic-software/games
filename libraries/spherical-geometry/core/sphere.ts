import { advance, geodesicDistance, geodesicThrough } from "./three-sphere.ts";
import type { Trigonometry } from "./trigonometry.ts";
import { linearCombination, type UnitVector3, type UnitVector4, unitTangent } from "./vector.ts";

export interface Pose {
  readonly position: UnitVector3;
  readonly heading: UnitVector3;
}

export interface Displacement {
  readonly forward: number;
  readonly right: number;
}

const onGreatSphere = ([x, y, z]: UnitVector3): UnitVector4 => [x, y, z, 0];
const fromGreatSphere = ([x, y, z]: UnitVector4): UnitVector3 => [x, y, z];

const cross = (a: UnitVector3, b: UnitVector3): UnitVector3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

function rotateHeading({ position, heading }: Pose, cosine: number, sine: number): Pose {
  const right = onGreatSphere(cross(heading, position));
  const rotated = linearCombination(onGreatSphere(heading), cosine, right, sine);
  return { position, heading: fromGreatSphere(unitTangent(onGreatSphere(position), rotated)) };
}

export const greatCircleDistance = (
  from: UnitVector3,
  to: UnitVector3,
  radius: number,
  trigonometry: Trigonometry = Math,
): number => geodesicDistance(onGreatSphere(from), onGreatSphere(to), radius, trigonometry);

export function initialHeading(from: UnitVector3, to: UnitVector3): UnitVector3 | undefined {
  const geodesic = geodesicThrough(onGreatSphere(from), onGreatSphere(to));
  return geodesic && fromGreatSphere(geodesic.direction);
}

export const turn = (
  pose: Pose,
  clockwiseRadians: number,
  { sin, cos }: Trigonometry = Math,
): Pose => rotateHeading(pose, cos(clockwiseRadians), sin(clockwiseRadians));

export function move(
  pose: Pose,
  { forward, right }: Displacement,
  radius: number,
  trigonometry: Trigonometry = Math,
): Pose {
  const distance = Math.sqrt(forward * forward + right * right);
  if (distance === 0) {
    return pose;
  }
  const course = rotateHeading(pose, forward / distance, right / distance);
  const arrival = advance(
    { position: onGreatSphere(course.position), direction: onGreatSphere(course.heading) },
    distance,
    radius,
    trigonometry,
  );
  return rotateHeading(
    { position: fromGreatSphere(arrival.position), heading: fromGreatSphere(arrival.direction) },
    forward / distance,
    -right / distance,
  );
}
