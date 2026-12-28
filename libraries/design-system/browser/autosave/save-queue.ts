interface Given<Change> {
  readonly keyOf?: (change: Change) => PropertyKey;
  readonly send: (
    batch: readonly [Change, ...Change[]],
    signal: AbortSignal,
  ) => Promise<"saved" | "stop">;
  readonly retryMilliseconds: number;
  readonly retrying: () => void;
  readonly drained?: () => void;
}

export function saveQueue<Change>(given: Given<Change>) {
  const over = new AbortController();
  const { signal } = over;
  const waiting = new Map<PropertyKey | undefined, Change>();
  const active = new Map<PropertyKey | undefined, Change>();
  let pending: PromiseWithResolvers<void> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let isSending = false;

  function takeWaiting() {
    for (const [key, change] of waiting) {
      active.set(key, change);
    }
    waiting.clear();
    return [...active.values()] as [Change, ...Change[]];
  }

  function settle(): void {
    clearTimeout(timer);
    pending?.resolve();
    pending = undefined;
  }

  function schedule(wait: number): void {
    clearTimeout(timer);
    timer = setTimeout(run, wait);
  }

  async function run(): Promise<void> {
    isSending = true;
    const result = await given.send(takeWaiting(), signal).catch(() => "retry");
    isSending = false;
    if (signal.aborted || result === "stop") {
      settle();
    } else if (result === "retry") {
      schedule(given.retryMilliseconds);
      given.retrying();
    } else {
      active.clear();
      if (waiting.size) {
        void run();
      } else {
        settle();
        given.drained?.();
      }
    }
  }

  return {
    signal,
    get pending() {
      return pending !== undefined;
    },
    give(change: Change, wait?: number): void {
      if (signal.aborted) {
        return;
      }
      waiting.set(given.keyOf?.(change), change);
      if (isSending || (pending && wait === undefined)) {
        return;
      }
      pending ??= Promise.withResolvers();
      if (wait === undefined) {
        void run();
      } else {
        schedule(wait);
      }
    },
    flush(deliver: (batch: readonly Change[]) => void): void {
      if (active.size || waiting.size) {
        deliver(takeWaiting());
      }
    },
    settled: (): Promise<void> => pending?.promise ?? Promise.resolve(),
    dispose(): void {
      over.abort();
      waiting.clear();
      active.clear();
      if (!isSending) {
        settle();
      }
    },
  };
}
