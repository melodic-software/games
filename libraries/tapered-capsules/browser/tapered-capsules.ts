import {
  attribute,
  cross,
  float,
  materialColor,
  mix,
  positionGeometry,
  select,
  transformNormalToView,
  varying,
  vec3,
} from "three/tsl";
import {
  Color,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  Mesh,
  MeshStandardNodeMaterial,
  type Node,
  type NodeMaterial,
  Sphere,
  Vector3,
  type Vector3Like,
} from "three/webgpu";

import { type CapsuleSegments, createCapsuleGeometry } from "./capsule-geometry.ts";

export interface TaperedCapsule {
  readonly start: Vector3Like;
  readonly startRadius: number;
  readonly end: Vector3Like;
  readonly endRadius: number;
  readonly color?: number;
}

export interface TaperedCapsulesOptions extends Partial<CapsuleSegments> {
  readonly maxCapsules: number;
  readonly material?: NodeMaterial;
}

export interface TaperedCapsules {
  readonly mesh: Mesh;
  update(capsules: readonly TaperedCapsule[]): void;
  dispose(): void;
}

const leastLength = 1e-6;
const white = 0xffffff;

interface Surface {
  readonly position: Node<"vec3">;
  readonly normal: Node<"vec3">;
}

function surfaceOfHull(): Surface {
  const startSphere = attribute<"vec4">("startSphere", "vec4");
  const endSphere = attribute<"vec4">("endSphere", "vec4");
  const azimuth = positionGeometry.x;
  const alongCap = positionGeometry.y;
  const isEndCap = positionGeometry.z.greaterThan(0.5);

  const span = endSphere.xyz.sub(startSphere.xyz);
  const length = span.length();
  const axis = select(
    length.greaterThan(leastLength),
    span.div(length.max(leastLength)),
    vec3(0, 1, 0),
  );
  const leastAlignedAxis = select(axis.x.abs().greaterThan(0.8), vec3(0, 0, 1), vec3(1, 0, 0));
  const side = cross(axis, leastAlignedAxis).normalize();
  const front = cross(side, axis);

  const sineOfTaper = startSphere.w.sub(endSphere.w).div(length.max(leastLength)).clamp(-1, 1);
  const seamLatitude = sineOfTaper.asin();
  const quarterTurn = float(Math.PI / 2);
  const latitude = select(
    isEndCap,
    mix(seamLatitude, quarterTurn, alongCap),
    mix(quarterTurn.negate(), seamLatitude, alongCap),
  );
  const normal = side
    .mul(azimuth.cos())
    .add(front.mul(azimuth.sin()))
    .mul(latitude.cos())
    .add(axis.mul(latitude.sin()));
  const sphere = select(isEndCap, endSphere, startSphere);
  return { position: sphere.xyz.add(normal.mul(sphere.w)), normal };
}

export function createTaperedCapsules({
  maxCapsules,
  material = new MeshStandardNodeMaterial(),
  capSegments = 6,
  radialSegments = 16,
}: TaperedCapsulesOptions): TaperedCapsules {
  const geometry = createCapsuleGeometry({ capSegments, radialSegments });
  const addAttribute = (name: string, itemSize: number): InstancedBufferAttribute => {
    const values = new InstancedBufferAttribute(new Float32Array(maxCapsules * itemSize), itemSize);
    values.setUsage(DynamicDrawUsage);
    geometry.setAttribute(name, values);
    return values;
  };
  const startSpheres = addAttribute("startSphere", 4);
  const endSpheres = addAttribute("endSphere", 4);
  const colors = addAttribute("capsuleColor", 3);
  const boundingSphere = new Sphere();
  geometry.boundingSphere = boundingSphere;
  geometry.instanceCount = 0;

  const { position, normal } = surfaceOfHull();
  material.positionNode = position;
  material.normalNode = varying(transformNormalToView(normal)).normalize();
  material.colorNode = attribute<"vec3">("capsuleColor", "vec3").mul(materialColor);

  const ball = new Sphere();
  const center = new Vector3();
  const linearColor = new Color();

  function writeSphere(
    spheres: InstancedBufferAttribute,
    index: number,
    { x, y, z }: Vector3Like,
    radius: number,
  ): void {
    spheres.setXYZW(index, x, y, z, radius);
    boundingSphere.union(ball.set(center.set(x, y, z), radius));
  }

  const mesh = new Mesh(geometry, material);
  mesh.raycast = () => undefined;

  return {
    mesh,
    update(capsules) {
      if (capsules.length > maxCapsules) {
        throw new RangeError(`${capsules.length} capsules do not fit into ${maxCapsules}`);
      }
      boundingSphere.makeEmpty();
      capsules.forEach(({ start, startRadius, end, endRadius, color = white }, index) => {
        writeSphere(startSpheres, index, start, startRadius);
        writeSphere(endSpheres, index, end, endRadius);
        const { r, g, b } = linearColor.setHex(color);
        colors.setXYZ(index, r, g, b);
      });
      geometry.instanceCount = capsules.length;
      for (const values of [startSpheres, endSpheres, colors]) {
        values.needsUpdate = true;
      }
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
