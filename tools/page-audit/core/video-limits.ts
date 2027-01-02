export interface MeasuredVideo {
  readonly width: number;
  readonly height: number;
  readonly seconds: number;
  readonly framesPerSecond: number;
  readonly longestGapMilliseconds: number;
  /** In dBFS. Null without any sound. */
  readonly peakDecibels: number | null;
  readonly hasSound: boolean;
}
export interface VideoLimits {
  readonly width: number;
  readonly height: number;
  readonly seconds: number;
  readonly minFps?: number | undefined;
  readonly maxGap?: number | undefined;
  readonly needSound: boolean;
}

const allowedSecondsOff = 0.5;
/** What FFmpeg calls silence: https://ffmpeg.org/ffmpeg-filters.html#silencedetect */
const silenceDecibels = -60;

const millisecondsPerSecond = 1000;
const decibelsPerFactorTen = 20;
const round = (value: number, digits: number): number => Number(value.toFixed(digits));

export function measureFrames(
  times: readonly number[],
  seconds: number,
): Pick<MeasuredVideo, "seconds" | "framesPerSecond" | "longestGapMilliseconds"> {
  const sorted = times.toSorted((one, other) => one - other);
  const gaps = sorted.map((time, index) => (sorted[index + 1] ?? seconds) - time);
  return {
    seconds: round(seconds, 2),
    framesPerSecond: round(times.length / seconds, 1),
    longestGapMilliseconds: round(
      gaps.reduce((longest, gap) => Math.max(longest, gap), 0) * millisecondsPerSecond,
      0,
    ),
  };
}

export function measurePeak(peak: number): Pick<MeasuredVideo, "peakDecibels" | "hasSound"> {
  const decibels = decibelsPerFactorTen * Math.log10(peak);
  return {
    peakDecibels: peak > 0 ? round(decibels, 1) : null,
    hasSound: decibels > silenceDecibels,
  };
}

export function findMissedLimits(video: MeasuredVideo, limits: VideoLimits): string[] {
  const { width, height, seconds, minFps, maxGap, needSound } = limits;
  return [
    video.width < width || video.height < height
      ? `${video.width}x${video.height}, not ${width}x${height}`
      : [],
    Math.abs(video.seconds - seconds) > allowedSecondsOff
      ? `${video.seconds} seconds long, not ${seconds}`
      : [],
    minFps !== undefined && video.framesPerSecond < minFps
      ? `${video.framesPerSecond} frames per second, not ${minFps}`
      : [],
    maxGap !== undefined && video.longestGapMilliseconds > maxGap
      ? `${video.longestGapMilliseconds} milliseconds between two frames, not ${maxGap}`
      : [],
    needSound && !video.hasSound ? "No sound" : [],
  ].flat();
}
