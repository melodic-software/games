import { openPixelRenderer } from "@melodic-software/browser-fixtures/three-renderer.ts";
import { createGpuParticles, type GpuParticles } from "@melodic-software/particle-system/three.ts";
import { float, vec3, vec4 } from "three/tsl";
import { AdditiveBlending, OrthographicCamera, Scene } from "three/webgpu";

const { renderer, backend, renderPixels } = await openPixelRenderer({ width: 128, height: 64 });
const camera = new OrthographicCamera(-4, 4, 2, -2, 0.1, 20);
camera.position.z = 10;
const onePixel = 1 / 16;

interface Fountain {
  readonly maxParticles: number;
  readonly emissionRate: number;
  readonly lifetime: number;
  readonly seed?: number;
}

const mist = ({ lifetime, ...settings }: Fountain): GpuParticles =>
  createGpuParticles({
    ...settings,
    gravity: 0,
    drag: 0,
    spawn: (random) => ({
      position: vec3(random().mul(8).sub(4), random().mul(4).sub(2), 0),
      velocity: vec3(0),
      lifetime: float(lifetime),
    }),
    size: () => float(onePixel),
    color: () => vec4(vec3(10 / 255), 1),
  });
const jet = (): GpuParticles =>
  createGpuParticles({
    maxParticles: 16,
    emissionRate: 1,
    gravity: 9.8,
    drag: 0.8,
    spawn: () => ({ position: vec3(-3, -1, 0), velocity: vec3(4, 6, 0), lifetime: float(9) }),
    size: () => float(onePixel * 3),
    color: () => vec4(1),
  });

let particles = jet();
const scene = new Scene();

function show(next: GpuParticles): void {
  particles.dispose();
  scene.clear();
  particles = next;
  particles.sprite.material.blending = AdditiveBlending;
  scene.add(particles.sprite);
}

const fixture = {
  backend,
  openMist: (settings: Fountain) => show(mist(settings)),
  openJet: () => show(jet()),
  run(steps: number, seconds: number): void {
    for (let step = 0; step < steps; step += 1) {
      particles.step(renderer, seconds);
    }
  },
  setEmissionRate(rate: number): void {
    particles.emissionRate = rate;
  },
  clear: () => particles.clear(),
  pixels: () => renderPixels(scene, camera),
};
Object.assign(globalThis, { fixture });
export type FountainFixture = typeof fixture;
