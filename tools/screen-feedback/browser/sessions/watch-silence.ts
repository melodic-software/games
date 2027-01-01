interface Given {
  readonly check: () => void;
  readonly quietMilliseconds: number;
  readonly signal: AbortSignal;
}

export function watchSilence({ check, quietMilliseconds, signal }: Given): () => void {
  let next: ReturnType<typeof setTimeout> | undefined;
  const isSeen = (): boolean => document.visibilityState === "visible";
  function heard(): void {
    clearTimeout(next);
    if (isSeen() && !signal.aborted) {
      next = setTimeout(check, quietMilliseconds);
    }
  }
  function visibilityChanged(): void {
    clearTimeout(next);
    if (isSeen()) {
      check();
    }
  }
  document.addEventListener("visibilitychange", visibilityChanged, { signal });
  signal.addEventListener("abort", () => clearTimeout(next), { once: true });
  return heard;
}
