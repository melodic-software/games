const wide = 480;
const samplesPerSecond = 22_050;
const quietestFullHeight = 0.01;
const heightOfLoudest = 0.8;
const widthOfBar = 0.6;

/** How loud a sound is along its way, for a drawing of it. */
export async function peaksOf(address: string): Promise<Float32Array> {
  const bytes = await (await fetch(address)).arrayBuffer();
  const context = new OfflineAudioContext(1, 1, samplesPerSecond);
  const sound = (await context.decodeAudioData(bytes)).getChannelData(0);
  const step = sound.length / wide;
  return Float32Array.from({ length: wide }, (_, index) =>
    sound
      .subarray(Math.floor(index * step), Math.ceil((index + 1) * step))
      .reduce((loudest, one) => Math.max(loudest, Math.abs(one)), 0),
  );
}

export function drawPeaks(canvas: HTMLCanvasElement, peaks: Float32Array): void {
  const box = canvas.getBoundingClientRect();
  canvas.width = Math.round(box.width * devicePixelRatio);
  canvas.height = Math.round(box.height * devicePixelRatio);
  const pen = canvas.getContext("2d");
  if (!pen) {
    return;
  }
  const loudest = Math.max(quietestFullHeight, ...peaks);
  const step = canvas.width / peaks.length;
  pen.fillStyle = getComputedStyle(canvas).color;
  peaks.forEach((peak, index) => {
    const high = Math.max(1, (peak / loudest) * canvas.height * heightOfLoudest);
    pen.fillRect(index * step, (canvas.height - high) / 2, Math.max(1, step * widthOfBar), high);
  });
}
