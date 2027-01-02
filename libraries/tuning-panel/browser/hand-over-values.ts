import type { Setting, Values } from "@melodic-software/tuning-values/value.ts";

interface Handed {
  read(): Values;
  set(id: string, to: Setting): void;
}
/**
 * Hands values over to tools/screen-feedback, as browser/adapter.ts there says for a part of a page.
 * Without that tool nothing happens. Call the answer when other values are to be read.
 */
export function handOverValues(values: Handed, signal: AbortSignal): () => void {
  const hearers = new Set<() => void>();
  const part = {
    values,
    signal,
    subscribe(changed: () => void) {
      hearers.add(changed);
      return () => hearers.delete(changed);
    },
  };
  const announce = (): unknown =>
    dispatchEvent(new CustomEvent("screen-feedback:announce-part", { detail: part }));
  addEventListener("screen-feedback:request-parts", announce, { signal });
  announce();
  return () => {
    for (const hear of hearers) {
      hear();
    }
  };
}
