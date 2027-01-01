import { Fn, float, If, Loop, mix, select, smoothstep, uniform, uniformArray } from "three/tsl";
import { type Node, Sphere, Vector3, type Vector3Like, Vector4 } from "three/webgpu";

export interface Capsule {
  readonly start: Vector3Like;
  readonly startRadius: number;
  readonly end: Vector3Like;
  readonly endRadius: number;
}

export interface Penumbra {
  readonly minWidth: number;
  readonly angularDiameterOfLight: number;
}

export interface CapsuleShadowsOptions {
  readonly maxCapsules: number;
  readonly penumbra?: Penumbra;
}

export interface CapsuleShadows {
  update(capsules: readonly Capsule[]): void;
  visibility(position: Node<"vec3">, directionToLight: Node<"vec3">): Node<"float">;
}

export const hazySunlight: Penumbra = { minWidth: 0.02, angularDiameterOfLight: 0.044 };

const leastLength = 1e-5;

interface CapsuleNodes {
  readonly start: Node<"vec4">;
  readonly end: Node<"vec4">;
}

interface Obstruction {
  readonly clearance: Node<"float">;
  readonly distance: Node<"float">;
}

function nearestToRay(
  { start, end }: CapsuleNodes,
  origin: Node<"vec3">,
  direction: Node<"vec3">,
): Obstruction {
  const toStart = start.xyz.sub(origin);
  const span = end.xyz.sub(start.xyz);
  const startAhead = toStart.dot(direction);
  const spanAhead = span.dot(direction);
  const startAside = toStart.sub(direction.mul(startAhead));
  const spanAside = span.sub(direction.mul(spanAhead));

  const lengthAside = spanAside.length().max(leastLength);
  const axisAside = spanAside.div(lengthAside);
  const rayAlongAxis = startAside.dot(axisAside).negate();
  const rayFromAxis = startAside.add(axisAside.mul(rayAlongAxis)).length();
  const taper = start.w.sub(end.w).div(lengthAside);
  const shiftByTaper = taper
    .mul(rayFromAxis)
    .div(taper.mul(taper).oneMinus().max(leastLength).sqrt());
  const shareOnOutline = select(
    taper.abs().greaterThanEqual(1),
    select(taper.greaterThan(0), float(0), float(1)),
    rayAlongAxis.sub(shiftByTaper).div(lengthAside),
  );

  const share = shareOnOutline.clamp(0, 1);
  const ahead = startAhead.add(spanAhead.mul(share));
  const aside = startAside.add(spanAside.mul(share));
  const behind = ahead.min(0);
  const radius = mix(start.w, end.w, share);
  return {
    clearance: aside.dot(aside).add(behind.mul(behind)).sqrt().sub(radius),
    distance: ahead.max(0),
  };
}

export function createCapsuleShadows({
  maxCapsules,
  penumbra = hazySunlight,
}: CapsuleShadowsOptions): CapsuleShadows {
  const spheres = (): Vector4[] => Array.from({ length: maxCapsules }, () => new Vector4());
  const starts = spheres();
  const ends = spheres();
  const startNodes = uniformArray<"vec4">(starts, "vec4");
  const endNodes = uniformArray<"vec4">(ends, "vec4");
  const count = uniform(0, "int");
  const bounds = new Sphere();
  const boundsCenter = uniform(bounds.center);
  const boundsRadius = uniform(0);
  const spreadOfLight = Math.tan(penumbra.angularDiameterOfLight / 2);
  const ball = new Sphere();
  const center = new Vector3();

  function setSphere(sphere: Vector4 | undefined, { x, y, z }: Vector3Like, radius: number): void {
    sphere?.set(x, y, z, radius);
    bounds.union(ball.set(center.set(x, y, z), radius));
  }

  const visibilityOf = Fn(([position, towardLight]: [Node<"vec3">, Node<"vec3">]) => {
    const direction = towardLight.normalize().toVar();
    const toBounds = boundsCenter.sub(position);
    const ahead = toBounds.dot(direction);
    const aside = toBounds.sub(direction.mul(ahead)).length();
    const farthest = ahead.add(boundsRadius).max(0);
    const mayReachBounds = ahead
      .greaterThan(boundsRadius.negate())
      .and(aside.lessThan(boundsRadius.add(farthest.mul(spreadOfLight))));
    const visible = float(1).toVar();
    If(mayReachBounds, () => {
      Loop({ type: "int", start: 0, end: count }, ({ i }) => {
        const capsule = { start: startNodes.element(i), end: endNodes.element(i) };
        const { clearance, distance } = nearestToRay(capsule, position, direction);
        const spread = distance.mul(spreadOfLight);
        const umbraEdge = spread.add(penumbra.minWidth).negate();
        visible.assign(visible.min(smoothstep(umbraEdge, spread, clearance)));
      });
    });
    return visible;
  });

  return {
    update(capsules) {
      if (capsules.length > maxCapsules) {
        throw new RangeError(`${capsules.length} capsules do not fit into ${maxCapsules}`);
      }
      bounds.makeEmpty();
      capsules.forEach(({ start, startRadius, end, endRadius }, index) => {
        setSphere(starts[index], start, startRadius);
        setSphere(ends[index], end, endRadius);
      });
      count.value = capsules.length;
      boundsRadius.value = bounds.radius;
    },
    visibility: (position, directionToLight) => visibilityOf(position, directionToLight),
  };
}
