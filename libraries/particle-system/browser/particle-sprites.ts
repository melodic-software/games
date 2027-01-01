import { instancedDynamicBufferAttribute, materialColor, materialOpacity } from "three/tsl";
import {
  Color,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  Sprite,
  SpriteNodeMaterial,
} from "three/webgpu";

import type { ParticleSystem } from "../core/index.ts";

export interface ParticleSprites {
  readonly sprite: Sprite;
  update(): void;
  dispose(): void;
}

export function createParticleSprites(
  system: Pick<ParticleSystem, "maxParticles" | "particles">,
  material: SpriteNodeMaterial = new SpriteNodeMaterial({ depthWrite: false }),
): ParticleSprites {
  const attributeOf = (itemSize: number): InstancedBufferAttribute =>
    new InstancedBufferAttribute(new Float32Array(system.maxParticles * itemSize), itemSize);
  const positions = attributeOf(3);
  const colors = attributeOf(4);
  const transforms = attributeOf(2);
  const attributes = [positions, colors, transforms];
  for (const attribute of attributes) {
    attribute.setUsage(DynamicDrawUsage);
  }

  const color = instancedDynamicBufferAttribute<"vec4">(colors, "vec4");
  const transform = instancedDynamicBufferAttribute<"vec2">(transforms, "vec2");
  material.positionNode = instancedDynamicBufferAttribute<"vec3">(positions, "vec3");
  material.scaleNode = transform.x;
  material.rotationNode = transform.y;
  material.colorNode = color.rgb.mul(materialColor);
  material.opacityNode = color.a.mul(materialOpacity);

  const sprite = new Sprite(material);
  sprite.frustumCulled = false;
  sprite.count = 0;
  const linearColor = new Color();

  return {
    sprite,
    update() {
      const { particles } = system;
      sprite.count = particles.length;
      particles.forEach((particle, index) => {
        const { x, y, z } = particle.position;
        const { r, g, b } = linearColor.setHex(particle.color);
        positions.setXYZ(index, x, y, z);
        colors.setXYZW(index, r, g, b, particle.opacity);
        transforms.setXY(index, particle.size, particle.rotation);
      });
      for (const attribute of attributes) {
        attribute.needsUpdate = true;
      }
    },
    dispose() {
      for (const attribute of attributes) {
        attribute.dispose();
      }
      material.dispose();
    },
  };
}
