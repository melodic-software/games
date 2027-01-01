import { openPixelRenderer } from "@melodic-software/browser-fixtures/three-renderer.ts";
import { createTaperedCapsules, type TaperedCapsule } from "@melodic-software/tapered-capsules";
import { normalView, vec4 } from "three/tsl";
import { MeshBasicNodeMaterial, OrthographicCamera, Raycaster, Scene, Vector2 } from "three/webgpu";

const { renderer, backend, renderPixels } = await openPixelRenderer({ width: 128, height: 64 });
const camera = new OrthographicCamera(-4, 4, 2, -2, 0.1, 40);
const scene = new Scene();
const segments = { capSegments: 24, radialSegments: 64 };
const painted = createTaperedCapsules({
  maxCapsules: 3,
  material: new MeshBasicNodeMaterial(),
  ...segments,
});
const normalMaterial = new MeshBasicNodeMaterial();
normalMaterial.outputNode = vec4(normalView.mul(0.5).add(0.5), 1);
const withNormals = createTaperedCapsules({
  maxCapsules: 1,
  material: normalMaterial,
  ...segments,
});
scene.add(painted.mesh, withNormals.mesh);

function look(atX: number): void {
  camera.position.set(atX, 0, 20);
  camera.updateMatrixWorld();
}

const fixture = {
  backend,
  draw(capsules: readonly TaperedCapsule[], cameraX = 0): Promise<number[]> {
    look(cameraX);
    withNormals.update([]);
    painted.update(capsules);
    const pixels = renderPixels(scene, camera);
    fixture.drawCalls = renderer.info.render.drawCalls;
    return pixels;
  },
  drawNormals(capsule: TaperedCapsule): Promise<number[]> {
    look(0);
    painted.update([]);
    withNormals.update([capsule]);
    return renderPixels(scene, camera);
  },
  drawCalls: 0,
  pickInMiddle(): number {
    const raycaster = new Raycaster();
    raycaster.setFromCamera(new Vector2(0, 0), camera);
    return raycaster.intersectObject(scene).length;
  },
};
Object.assign(globalThis, { fixture });
