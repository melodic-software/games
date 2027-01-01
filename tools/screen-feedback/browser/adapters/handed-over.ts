import type { Adapter } from "../adapter.ts";

const name = "screenFeedback";

export function handedOver(changed: () => void): () => Adapter | undefined {
  let adapter = Reflect.get(globalThis, name) as Adapter | undefined;
  Object.defineProperty(globalThis, name, {
    configurable: true,
    enumerable: false,
    get: () => adapter,
    set(next: Adapter | undefined) {
      adapter = next;
      changed();
    },
  });
  return () => adapter;
}
