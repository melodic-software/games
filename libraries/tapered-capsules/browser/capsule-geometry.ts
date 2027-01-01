import { Float32BufferAttribute, InstancedBufferGeometry } from "three/webgpu";

export interface CapsuleSegments {
  readonly capSegments: number;
  readonly radialSegments: number;
}

export function createCapsuleGeometry({
  capSegments,
  radialSegments,
}: CapsuleSegments): InstancedBufferGeometry {
  const ringPoints: number[] = [];
  const indices: number[] = [];
  const verticesPerRing = radialSegments + 1;
  const ringsPerCap = capSegments + 1;
  for (const end of [0, 1]) {
    for (let ring = 0; ring < ringsPerCap; ring += 1) {
      for (let side = 0; side < verticesPerRing; side += 1) {
        ringPoints.push((side / radialSegments) * 2 * Math.PI, ring / capSegments, end);
      }
    }
  }
  for (let ring = 0; ring < ringsPerCap * 2 - 1; ring += 1) {
    for (let side = 0; side < radialSegments; side += 1) {
      const lower = ring * verticesPerRing + side;
      const upper = lower + verticesPerRing;
      indices.push(lower, upper, lower + 1, lower + 1, upper, upper + 1);
    }
  }
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(ringPoints, 3));
  geometry.setIndex(indices);
  return geometry;
}
