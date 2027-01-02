import type { Adapter, PartOfPage } from "../adapter.ts";

const name = "screenFeedback";
const announcing = "screen-feedback:announce-part";
const requesting = "screen-feedback:request-parts";

interface Hears {
  added(adapter: Adapter): void;
  removed(adapter: Adapter): void;
}

export function handedOver({ added, removed }: Hears): () => readonly Adapter[] {
  let assigned = Reflect.get(globalThis, name) as Adapter | undefined;
  const parts = new Set<Adapter>();
  const over = new AbortController();
  const { signal } = over;

  function take(event: Event): void {
    const { detail: part } = event as CustomEvent<PartOfPage>;
    if (parts.has(part) || part.signal?.aborted) {
      return;
    }
    const leave = (): void => {
      parts.delete(part);
      removed(part);
    };
    part.signal?.addEventListener("abort", leave, { once: true, signal });
    parts.add(part);
    added(part);
  }
  Object.defineProperty(globalThis, name, {
    configurable: true,
    enumerable: false,
    get: () => assigned,
    set(next: Adapter | undefined) {
      const before = assigned;
      assigned = next;
      if (before) {
        removed(before);
      }
      if (next) {
        added(next);
      }
    },
  });
  if (assigned) {
    added(assigned);
  }
  addEventListener(announcing, take, { signal });
  dispatchEvent(new Event(requesting));
  addEventListener(requesting, () => over.abort(), { signal });
  return () => (assigned ? [assigned, ...parts] : [...parts]);
}
