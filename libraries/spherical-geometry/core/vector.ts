export type UnitVector3 = readonly [x: number, y: number, z: number];
export type UnitVector4 = readonly [x: number, y: number, z: number, w: number];
type Vector4 = readonly [x: number, y: number, z: number, w: number];

const dot = (a: Vector4, b: Vector4): number =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];

export const norm = (a: Vector4): number => Math.sqrt(dot(a, a));

export const linearCombination = (
  a: Vector4,
  weightOfA: number,
  b: Vector4,
  weightOfB: number,
): Vector4 => [
  a[0] * weightOfA + b[0] * weightOfB,
  a[1] * weightOfA + b[1] * weightOfB,
  a[2] * weightOfA + b[2] * weightOfB,
  a[3] * weightOfA + b[3] * weightOfB,
];

export function normalize(a: Vector4): UnitVector4 {
  const length = norm(a);
  return [a[0] / length, a[1] / length, a[2] / length, a[3] / length];
}

export const tangentPart = (position: UnitVector4, vector: Vector4): Vector4 =>
  linearCombination(vector, 1, position, -dot(position, vector));

export const unitTangent = (position: UnitVector4, vector: Vector4): UnitVector4 =>
  normalize(tangentPart(position, normalize(tangentPart(position, vector))));
