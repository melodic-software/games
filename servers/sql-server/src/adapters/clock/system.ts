export interface SystemClock {
  setTimeout(callback: () => void, ms: number): ReturnType<typeof setTimeout>;
  clearTimeout(handle: ReturnType<typeof setTimeout> | undefined): void;
  now(): number;
  monotonic(): number;
}

export const systemClock: Readonly<SystemClock> = Object.freeze({
  setTimeout: (callback: () => void, ms: number): ReturnType<typeof setTimeout> =>
    setTimeout(callback, ms),
  clearTimeout: (handle: ReturnType<typeof setTimeout> | undefined): void => clearTimeout(handle),
  now: (): number => Date.now(),
  monotonic: (): number => performance.now(),
});
