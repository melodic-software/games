interface FakeTimer {
  readonly at: number;
  readonly order: number;
  readonly callback: () => void;
}

export interface FakeClockOptions {
  readonly epochMs?: number;
}

export interface FakeClock {
  setTimeout(callback: () => void, ms: number): FakeTimer;
  clearTimeout(timer: FakeTimer | undefined): void;
  now(): number;
  monotonic(): number;
  advance(ms: number): void;
  pending(): number;
}

export function createFakeClock({
  epochMs = Date.UTC(2026, 0, 1),
}: FakeClockOptions = {}): FakeClock {
  let now = 0;
  let sequence = 0;
  const timers = new Set<FakeTimer>();
  return {
    setTimeout(callback: () => void, ms: number): FakeTimer {
      const timer: FakeTimer = { at: now + Math.max(0, ms), order: sequence++, callback };
      timers.add(timer);
      return timer;
    },
    clearTimeout(timer: FakeTimer | undefined): void {
      if (timer !== undefined) {
        timers.delete(timer);
      }
    },
    now: (): number => epochMs + now,
    monotonic: (): number => now,
    advance(ms: number): void {
      const target = now + ms;
      for (;;) {
        const due = [...timers]
          .filter((timer) => timer.at <= target)
          .sort((a, b) => a.at - b.at || a.order - b.order)[0];
        if (due === undefined) {
          break;
        }
        timers.delete(due);
        now = Math.max(now, due.at);
        due.callback();
      }
      now = target;
    },
    pending: (): number => timers.size,
  };
}
