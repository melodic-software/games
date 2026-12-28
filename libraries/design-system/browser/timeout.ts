import { word } from "./strings.ts";

const millisecondsPerSecond = 1000;

export class TookTooLong extends Error {
  constructor(milliseconds: number) {
    super(
      word("trouble.tookTooLong", { seconds: Math.round(milliseconds / millisecondsPerSecond) }),
    );
  }
}

interface Limit {
  readonly milliseconds: number;
  readonly stopped?: AbortSignal;
}

/** Waits for work, but never without an end. The work itself is told when nobody waits for it any more. */
export async function withinTime<Result>(
  { milliseconds, stopped }: Limit,
  work: (signal: AbortSignal) => Promise<Result>,
): Promise<Result> {
  const late = new AbortController();
  const timer = setTimeout(() => late.abort(new TookTooLong(milliseconds)), milliseconds);
  const signal = stopped ? AbortSignal.any([late.signal, stopped]) : late.signal;
  const { promise: ended, reject } = Promise.withResolvers<never>();
  signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  try {
    signal.throwIfAborted();
    return await Promise.race([work(signal), ended]);
  } finally {
    clearTimeout(timer);
  }
}
