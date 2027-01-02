import type { Adapter, Feedback } from "../adapter.ts";

type AskedOften = "objects" | "values" | "lists";
export interface OpenPart {
  readonly adapter: Adapter;
  attempt<Result>(act: () => Result): Result | undefined;
  askUntilFaulty<Result>(kind: AskedOften, act: () => Result): Result | undefined;
  pause(): void;
  goOn(): void;
  tellReady(feedback: Feedback): void;
  close(): void;
}
const { reportError } = globalThis;

function attempt<Result>(act: () => Result): Result | undefined {
  try {
    return act();
  } catch (error) {
    reportError(error);
    return undefined;
  }
}
export function openPart(adapter: Adapter, changed: () => void): OpenPart {
  const faulty = new Set<AskedOften>();
  let letGo: (() => void) | undefined;
  const unsubscribe = attempt(() => adapter.subscribe?.(changed));

  function goOn(): void {
    const act = letGo;
    letGo = undefined;
    attempt(() => act?.());
  }
  return {
    adapter,
    attempt,
    askUntilFaulty(kind, act) {
      if (faulty.has(kind)) {
        return undefined;
      }
      try {
        return act();
      } catch (error) {
        faulty.add(kind);
        reportError(error);
        return undefined;
      }
    },
    pause() {
      letGo = attempt(() => adapter.pause?.());
    },
    goOn,
    tellReady: (feedback) => attempt(() => adapter.onReady?.(feedback)),
    close() {
      goOn();
      attempt(() => unsubscribe?.());
    },
  };
}
