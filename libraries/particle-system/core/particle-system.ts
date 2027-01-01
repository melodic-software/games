import { dampedFall, type Forces } from "./damped-fall.ts";

export type Range = readonly [min: number, max: number];

export interface Vector3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface Ground {
  readonly height: number;
  readonly friction: number;
}

export interface ParticleSettings extends Forces {
  readonly maxParticles: number;
  readonly lifetime: Range;
  readonly fadeOut: number;
  readonly maxAngularSpeed: number;
  readonly ground?: Ground;
}

export interface Burst {
  readonly position: Vector3;
  readonly count: number;
  readonly velocity: Vector3;
  readonly velocitySpread: number;
  readonly size: Range;
  readonly colors: readonly [number, ...number[]];
}

export interface Particle {
  readonly position: Vector3;
  readonly velocity: Vector3;
  readonly rotation: number;
  readonly size: number;
  readonly color: number;
  readonly opacity: number;
}

export interface ParticleSystem {
  readonly maxParticles: number;
  readonly particles: readonly Particle[];
  burst(burst: Burst): void;
  step(seconds: number): void;
  clear(): void;
}

export const confetti: ParticleSettings = {
  maxParticles: 300,
  gravity: 3.4,
  drag: 2.4,
  lifetime: [1.6, 3.2],
  fadeOut: 0.3,
  maxAngularSpeed: 8,
  ground: { height: 0, friction: 13 },
};

type Mutable<Type> = { -readonly [Key in keyof Type]: Type[Key] };

interface SimulatedParticle extends Mutable<Particle> {
  readonly position: Mutable<Vector3>;
  readonly velocity: Mutable<Vector3>;
  angularVelocity: number;
  secondsLeft: number;
}

const between = ([min, max]: Range, share: number): number => min + (max - min) * share;

function randomDirection(random: () => number): Vector3 {
  const y = between([-1, 1], random());
  const azimuth = random() * 2 * Math.PI;
  const horizontal = Math.sqrt(1 - y * y);
  return { x: horizontal * Math.cos(azimuth), y, z: horizontal * Math.sin(azimuth) };
}

function restOnGround(particle: SimulatedParticle, height: number, velocityKept: number): void {
  const { position, velocity } = particle;
  position.y = height;
  velocity.x *= velocityKept;
  velocity.y = Math.max(0, velocity.y);
  velocity.z *= velocityKept;
  particle.angularVelocity *= velocityKept;
}

export function createParticleSystem(
  settings: ParticleSettings,
  random: () => number,
): ParticleSystem {
  const { maxParticles, lifetime, fadeOut, maxAngularSpeed, ground } = settings;
  const particles: SimulatedParticle[] = [];

  const opacityWith = (secondsLeft: number): number => Math.min(1, secondsLeft / fadeOut);

  function emit({ position, velocity, velocitySpread, size }: Burst, color: number): void {
    const direction = randomDirection(random);
    const speed = velocitySpread * random();
    const secondsLeft = between(lifetime, random());
    particles.push({
      position: { x: position.x, y: position.y, z: position.z },
      velocity: {
        x: velocity.x + direction.x * speed,
        y: velocity.y + direction.y * speed,
        z: velocity.z + direction.z * speed,
      },
      rotation: random() * 2 * Math.PI,
      angularVelocity: between([-maxAngularSpeed, maxAngularSpeed], random()),
      size: between(size, random()),
      color,
      secondsLeft,
      opacity: opacityWith(secondsLeft),
    });
  }

  return {
    maxParticles,
    particles,
    burst(burst) {
      for (let index = 0; index < burst.count; index += 1) {
        emit(burst, burst.colors[index % burst.colors.length] ?? burst.colors[0]);
      }
      particles.splice(0, particles.length - maxParticles);
    },
    step(seconds) {
      const fall = dampedFall(settings, seconds);
      const keptByFriction = Math.exp(-(ground?.friction ?? 0) * seconds);
      let alive = 0;
      for (const particle of particles) {
        particle.secondsLeft -= seconds;
        if (particle.secondsLeft <= 0) {
          continue;
        }
        const { position, velocity } = particle;
        position.x += velocity.x * fall.secondsOfTravel;
        position.y += velocity.y * fall.secondsOfTravel - fall.heightLost;
        position.z += velocity.z * fall.secondsOfTravel;
        velocity.x *= fall.velocityKept;
        velocity.y = velocity.y * fall.velocityKept - fall.speedGained;
        velocity.z *= fall.velocityKept;
        particle.rotation += particle.angularVelocity * seconds;
        if (ground && position.y < ground.height) {
          restOnGround(particle, ground.height, keptByFriction);
        }
        particle.opacity = opacityWith(particle.secondsLeft);
        particles[alive] = particle;
        alive += 1;
      }
      particles.length = alive;
    },
    clear() {
      particles.length = 0;
    },
  };
}
