import {
  BufferTarget,
  Conversion,
  EncodedPacketSink,
  FilePathSource,
  Input,
  MP4,
  Mp4OutputFormat,
  Output,
} from "mediabunny";
import type { Page } from "playwright-core";

import { type MeasuredVideo, measureFrames, measurePeak } from "../core/video-limits.ts";

async function copySound(input: Input): Promise<string | undefined> {
  if (!(await input.getPrimaryAudioTrack())) {
    return;
  }
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat(), target });
  const conversion = await Conversion.init({ input, output, video: { discard: true } });
  await conversion.execute();
  return target.buffer ? Buffer.from(target.buffer).toString("base64") : undefined;
}

async function findPeak(sound: string): Promise<number> {
  const { buffer } = Uint8Array.fromBase64(sound);
  const decoded = await new OfflineAudioContext(1, 1, 48_000).decodeAudioData(buffer);
  let peak = 0;
  for (let channel = 0; channel < decoded.numberOfChannels; channel++) {
    for (const sample of decoded.getChannelData(channel)) {
      peak = Math.max(peak, Math.abs(sample));
    }
  }
  return peak;
}

/** Reads the saved file. The page only decodes the sound. */
export async function measureVideo(file: string, page: Page): Promise<MeasuredVideo> {
  using input = new Input({ source: new FilePathSource(file), formats: [MP4] });
  const video = await input.getPrimaryVideoTrack();
  if (!video) {
    throw new Error("The recording has no picture.");
  }
  const times: number[] = [];
  for await (const { timestamp } of new EncodedPacketSink(video).packets()) {
    times.push(timestamp);
  }
  const sound = await copySound(input);
  return {
    width: video.displayWidth,
    height: video.displayHeight,
    ...measureFrames(times, await input.computeDuration()),
    ...measurePeak(sound === undefined ? 0 : await page.evaluate(findPeak, sound)),
  };
}
