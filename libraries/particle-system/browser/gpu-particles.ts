import {
  Fn,
  float,
  hash,
  If,
  instancedArray,
  instanceIndex,
  select,
  uniform,
  vec3,
  vec4,
} from "three/tsl";
import { type Node, Sprite, SpriteNodeMaterial, type WebGPURenderer } from "three/webgpu";

import { dampedFall, type Forces } from "../core/damped-fall.ts";

export interface Spawn {
  readonly position: Node<"vec3">;
  readonly velocity: Node<"vec3">;
  readonly lifetime: Node<"float">;
}

export interface ParticleNodes extends Spawn {
  readonly age: Node<"float">;
}

export interface GpuParticleSettings extends Forces {
  readonly maxParticles: number;
  readonly emissionRate: number;
  readonly seed?: number;
  readonly spawn: (random: () => Node<"float">) => Spawn;
  readonly size: (particle: ParticleNodes) => Node<"float">;
  readonly color: (particle: ParticleNodes) => Node<"vec4">;
}

export interface GpuParticles {
  readonly sprite: Sprite;
  emissionRate: number;
  step(renderer: WebGPURenderer, seconds: number): void;
  clear(): void;
  dispose(): void;
}

const uintRange = 2 ** 32;
const oddMultiplierOfParticle = 2_654_435_769;
const oddMultiplierOfDraw = 2_246_822_507;
const oddMultiplierOfSeed = 3_266_489_917;

const offsetOf = (draw: number, seed: number): number =>
  (Math.imul(draw, oddMultiplierOfDraw) + Math.imul(seed, oddMultiplierOfSeed)) >>> 0;

const particleFrom = (
  positionAndAge: Node<"vec4">,
  velocityAndLifetime: Node<"vec4">,
): ParticleNodes => ({
  position: positionAndAge.xyz,
  age: positionAndAge.w,
  velocity: velocityAndLifetime.xyz,
  lifetime: velocityAndLifetime.w,
});

export function createGpuParticles(settings: GpuParticleSettings): GpuParticles {
  const { maxParticles, seed = 0, spawn, size, color } = settings;
  const motions = instancedArray(maxParticles, "vec4");
  const lives = instancedArray(maxParticles, "vec4");

  const firstSlot = uniform(0, "uint");
  const spawnCount = uniform(0, "uint");
  const firstSerial = uniform(0, "uint");
  const deltaTime = uniform(0);
  const velocityKept = uniform(1);
  const secondsOfTravel = uniform(0);
  const speedGained = uniform(0);
  const heightLost = uniform(0);

  const advance = Fn(() => {
    const motion = motions.element(instanceIndex);
    const life = lives.element(instanceIndex);
    const nextMotion = motion.toVar();
    const nextLife = life.toVar();
    const order = instanceIndex.add(maxParticles).sub(firstSlot).mod(maxParticles);
    If(order.lessThan(spawnCount), () => {
      const state = firstSerial.add(order).mul(oddMultiplierOfParticle).toVar();
      let draws = 0;
      const random = (): Node<"float"> => {
        draws += 1;
        return hash(state.add(offsetOf(draws, seed)));
      };
      const { position, velocity, lifetime } = spawn(random);
      nextMotion.assign(vec4(position, 0));
      nextLife.assign(vec4(velocity, lifetime));
    }).Else(() => {
      const velocity = nextLife.xyz;
      const fallen = vec3(0, heightLost, 0);
      nextMotion.assign(
        vec4(
          nextMotion.xyz.add(velocity.mul(secondsOfTravel)).sub(fallen),
          nextMotion.w.add(deltaTime),
        ),
      );
      nextLife.assign(vec4(velocity.mul(velocityKept).sub(vec3(0, speedGained, 0)), nextLife.w));
    });
    motion.assign(nextMotion);
    life.assign(nextLife);
  })().compute(maxParticles);

  const particle = particleFrom(motions.toAttribute(), lives.toAttribute());
  const material = new SpriteNodeMaterial({ depthWrite: false });
  material.positionNode = particle.position;
  material.scaleNode = select(particle.age.lessThan(particle.lifetime), size(particle), float(0));
  material.colorNode = color(particle);
  const sprite = new Sprite(material);
  sprite.frustumCulled = false;
  sprite.count = 0;

  let spawnsDue = 0;
  let spawned = 0;
  let nextSlot = 0;

  const particles: GpuParticles = {
    sprite,
    emissionRate: settings.emissionRate,
    step(renderer, seconds) {
      spawnsDue += particles.emissionRate * seconds;
      const wanted = Math.floor(spawnsDue);
      spawnsDue -= wanted;
      const kept = Math.min(wanted, maxParticles);
      const fall = dampedFall(settings, seconds);
      firstSlot.value = nextSlot;
      spawnCount.value = kept;
      firstSerial.value = spawned % uintRange;
      deltaTime.value = seconds;
      velocityKept.value = fall.velocityKept;
      secondsOfTravel.value = fall.secondsOfTravel;
      speedGained.value = fall.speedGained;
      heightLost.value = fall.heightLost;
      renderer.compute(advance);
      spawned += wanted;
      nextSlot = (nextSlot + kept) % maxParticles;
      sprite.count = Math.min(maxParticles, sprite.count + kept);
    },
    clear() {
      spawnsDue = 0;
      nextSlot = 0;
      sprite.count = 0;
    },
    dispose() {
      advance.dispose();
      motions.value.dispose();
      lives.value.dispose();
      material.dispose();
    },
  };
  return particles;
}
