import { openPixelRenderer } from "@melodic-software/browser-fixtures/three-renderer.ts";
import {
  type Capsule,
  createCapsuleShadows,
  type Penumbra,
} from "@melodic-software/capsule-shadows";
import { positionWorld, uniform, vec3 } from "three/tsl";
import {
  Mesh,
  MeshBasicNodeMaterial,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  Vector3,
  type Vector3Like,
} from "three/webgpu";

const { backend, renderPixels } = await openPixelRenderer({ width: 128, height: 64 });
const camera = new OrthographicCamera(-4, 4, 2, -2, 0.1, 40);
camera.position.y = 20;
camera.lookAt(0, 0, 0);

export interface LitFloor {
  readonly capsules: readonly Capsule[];
  readonly directionToLight: Vector3Like;
  readonly penumbra: Penumbra;
}

function drawFloor({ capsules, directionToLight, penumbra }: LitFloor): Promise<number[]> {
  const shadows = createCapsuleShadows({ maxCapsules: 4, penumbra });
  const light = uniform(new Vector3().copy(directionToLight));
  const material = new MeshBasicNodeMaterial();
  material.colorNode = vec3(shadows.visibility(positionWorld, light));
  const floor = new Mesh(new PlaneGeometry(8, 4).rotateX(-Math.PI / 2), material);
  const scene = new Scene();
  scene.add(floor);
  shadows.update(capsules);
  return renderPixels(scene, camera);
}

Object.assign(globalThis, { fixture: { backend, drawFloor } });
