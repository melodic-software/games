import assert from "node:assert/strict";
import test from "node:test";

import {
  type Burst,
  confetti,
  createParticleSystem,
  type Particle,
  type ParticleSettings,
  type Vector3,
} from "./index.ts";

function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48_271) % 2_147_483_647;
    return state / 2_147_483_647;
  };
}

const woodChips: ParticleSettings = {
  maxParticles: 300,
  gravity: 9.8,
  drag: 1.5,
  lifetime: [1, 4],
  fadeOut: 0.5,
  maxAngularSpeed: 20,
  ground: { height: 0, friction: 6 },
};
const fromTheSaw: Burst = {
  position: { x: 0, y: 1.1, z: 0 },
  count: 100,
  velocity: { x: 4, y: 2, z: 0 },
  velocitySpread: 1.5,
  size: [0.002, 0.009],
  colors: [0xc8a165, 0xe0c08a],
};
const beech = 0xe3c9a0;
const walnut = 0x5c4033;

const distance = (a: Vector3, b: Vector3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

function only(particles: readonly Particle[]): Particle {
  assert.equal(particles.length, 1);
  return particles[0] as Particle;
}

test("a full system drops its oldest particles for new ones", () => {
  const chips = createParticleSystem(woodChips, seededRandom(1));
  chips.burst({ ...fromTheSaw, count: 250, colors: [beech] });
  chips.burst({ ...fromTheSaw, count: 120, colors: [walnut] });
  const colors = chips.particles.map(({ color }) => color);
  assert.deepEqual(colors, [...Array(180).fill(beech), ...Array(120).fill(walnut)]);
  chips.burst({ ...fromTheSaw, count: 1000 });
  assert.equal(chips.particles.length, chips.maxParticles);
});

test("every particle leaves within the ranges of its burst, in all directions alike", () => {
  const chips = createParticleSystem({ ...woodChips, maxParticles: 5000 }, seededRandom(2));
  chips.burst({ ...fromTheSaw, count: 5000 });
  const sum = { x: 0, y: 0, z: 0 };
  for (const { velocity, size } of chips.particles) {
    assert.ok(distance(velocity, fromTheSaw.velocity) <= fromTheSaw.velocitySpread + 1e-9);
    assert.ok(size >= 0.002 && size <= 0.009, String(size));
    sum.x += velocity.x / 5000;
    sum.y += velocity.y / 5000;
    sum.z += velocity.z / 5000;
  }
  assert.ok(distance(sum, fromTheSaw.velocity) < 0.05, JSON.stringify(sum));
});

test("a long step and many short ones lead to the same place", () => {
  const random = seededRandom(3);
  for (let round = 0; round < 300; round += 1) {
    const settings: ParticleSettings = {
      maxParticles: 1,
      gravity: random() * 20,
      drag: round % 3 === 0 ? 0 : random() ** 4 * 10,
      lifetime: [5, 5],
      fadeOut: 1,
      maxAngularSpeed: 9,
    };
    const seed = 1 + round;
    const [coarse, fine] = [1, 90].map((steps) => {
      const system = createParticleSystem(settings, seededRandom(seed));
      system.burst({ ...fromTheSaw, count: 1 });
      for (let step = 0; step < steps; step += 1) {
        system.step(1.5 / steps);
      }
      return only(system.particles);
    }) as [Particle, Particle];
    const about = JSON.stringify(settings);
    assert.ok(distance(coarse.position, fine.position) < 1e-3, about);
    assert.ok(distance(coarse.velocity, fine.velocity) < 1e-3, about);
    assert.ok(Math.abs(coarse.rotation - fine.rotation) < 1e-9, about);
  }
});

test("without drag a particle follows the parabola of free fall", () => {
  const settings = { ...woodChips, drag: 0, lifetime: [9, 9] } as const;
  const { ground: _, ...overAPit } = settings;
  const chips = createParticleSystem(overAPit, seededRandom(4));
  chips.burst({ ...fromTheSaw, count: 1, velocitySpread: 0 });
  chips.step(2);
  const { position, velocity } = only(chips.particles);
  assert.ok(distance(position, { x: 8, y: 1.1 + 4 - 19.6, z: 0 }) < 1e-9);
  assert.ok(distance(velocity, { x: 4, y: 2 - 19.6, z: 0 }) < 1e-9);
});

test("with drag a falling particle settles at the speed where drag equals gravity", () => {
  const { ground: _, ...overAPit } = woodChips;
  const chips = createParticleSystem({ ...overAPit, lifetime: [60, 60] }, seededRandom(5));
  chips.burst({ ...fromTheSaw, count: 1 });
  chips.step(30);
  const { velocity } = only(chips.particles);
  assert.ok(distance(velocity, { x: 0, y: -9.8 / 1.5, z: 0 }) < 1e-9, JSON.stringify(velocity));
});

test("no particle sinks below the ground, and friction stops those that lie on it", () => {
  const settings = {
    ...woodChips,
    lifetime: [9, 9],
    ground: { height: 0.4, friction: 6 },
  } as const;
  const chips = createParticleSystem(settings, seededRandom(6));
  chips.burst(fromTheSaw);
  for (let step = 0; step < 240; step += 1) {
    chips.step(1 / 60);
    assert.ok(chips.particles.every(({ position }) => position.y >= 0.4));
  }
  assert.equal(chips.particles.length, fromTheSaw.count);
  const before = chips.particles.map(({ position, rotation }) => ({ ...position, rotation }));
  chips.step(1 / 60);
  chips.particles.forEach(({ position, rotation }, index) => {
    const last = before[index] ?? assert.fail();
    assert.ok(distance(position, last) < 1e-4, "it still slides");
    assert.ok(Math.abs(rotation - last.rotation) < 1e-4, "it still turns");
  });
});

test("particles live as long as their lifetime says, and fade out at its end", () => {
  const chips = createParticleSystem(woodChips, seededRandom(7));
  chips.burst(fromTheSaw);
  chips.step(0.45);
  assert.ok(chips.particles.every(({ opacity }) => opacity === 1));
  chips.step(0.5);
  assert.equal(chips.particles.length, fromTheSaw.count);
  let last = chips.particles.map(({ opacity }) => opacity);
  assert.ok(
    last.some((opacity) => opacity < 1),
    "none fades",
  );
  for (let step = 0; step < 31; step += 1) {
    const before = new Map(chips.particles.map((particle) => [particle, particle.opacity]));
    chips.step(0.1);
    last = chips.particles.map(({ opacity }) => opacity);
    assert.ok(chips.particles.every((one) => one.opacity <= (before.get(one) ?? 0)));
    assert.ok(last.every((opacity) => opacity > 0 && opacity <= 1));
  }
  assert.equal(chips.particles.length, 0);
});

test("the same seed gives the same particles, and another seed gives others", () => {
  const [first, again, other] = [8, 8, 9].map((seed) => {
    const system = createParticleSystem(confetti, seededRandom(seed));
    system.burst(fromTheSaw);
    system.step(0.25);
    return structuredClone(system.particles);
  });
  assert.deepEqual(first, again);
  assert.notDeepEqual(first, other);
});

test("a cleared system is empty and takes new bursts", () => {
  const chips = createParticleSystem(woodChips, seededRandom(10));
  chips.burst(fromTheSaw);
  chips.clear();
  assert.equal(chips.particles.length, 0);
  chips.burst({ ...fromTheSaw, count: 3 });
  assert.equal(chips.particles.length, 3);
});
