import { openPixelRenderer } from "@melodic-software/browser-fixtures/three-renderer.ts";
import type { Particle } from "@melodic-software/particle-system";
import { createParticleSprites } from "@melodic-software/particle-system/three.ts";
import { OrthographicCamera, Scene } from "three/webgpu";

const { backend, renderPixels } = await openPixelRenderer({ width: 128, height: 64 });
const camera = new OrthographicCamera(-4, 4, 2, -2, 0.1, 20);
camera.position.z = 10;
const system: { maxParticles: number; particles: readonly Particle[] } = {
  maxParticles: 8,
  particles: [],
};
const sprites = createParticleSprites(system);
const scene = new Scene();
scene.add(sprites.sprite);

function drawParticles(particles: readonly Particle[]): Promise<number[]> {
  system.particles = particles;
  sprites.update();
  return renderPixels(scene, camera);
}

Object.assign(globalThis, { fixture: { backend, drawParticles } });
