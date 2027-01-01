import { type Camera, RenderTarget, type Scene, WebGPURenderer } from "three/webgpu";

export type Backend = "webgpu" | "webgl";

export interface PixelRenderer {
  readonly renderer: WebGPURenderer;
  readonly backend: Backend;
  renderPixels(scene: Scene, camera: Camera): Promise<number[]>;
}

const channels = 4;

export async function openPixelRenderer(size: {
  readonly width: number;
  readonly height: number;
}): Promise<PixelRenderer> {
  const { width, height } = size;
  const forceWebGL = new URLSearchParams(location.search).get("backend") === "webgl";
  const renderer = new WebGPURenderer({ antialias: false, forceWebGL });
  renderer.setClearColor(0x000000, 1);
  await renderer.init();
  const backend: Backend = "isWebGPUBackend" in renderer.backend ? "webgpu" : "webgl";
  const target = new RenderTarget(width, height);
  return {
    renderer,
    backend,
    async renderPixels(scene, camera) {
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      const pixels = await renderer.readRenderTargetPixelsAsync(target, 0, 0, width, height);
      const rows = Array.from({ length: height }, (_, row) => [
        ...pixels.subarray(row * width * channels, (row + 1) * width * channels),
      ]);
      return (backend === "webgl" ? rows.reverse() : rows).flat();
    },
  };
}
