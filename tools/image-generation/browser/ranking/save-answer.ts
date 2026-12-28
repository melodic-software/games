import { send } from "./api-client.ts";
import type { ChangedSet, Saving } from "./messages.ts";
import { word } from "./strings.ts";

const millisecondsBetweenTries = 1000;

/** Sends each change at once. While the program cannot be reached, it keeps the changes and tries again. */
export function openSaving(visit: string, tell: (problem: string) => void) {
  const over = new AbortController();
  const { signal } = over;
  const waiting = new Map<number, ChangedSet>();
  const onTheWay = new Map<number, ChangedSet>();
  let turn = 0;
  let running: Promise<void> | undefined;

  const sendOnTheWay = (isLast = false): Promise<Response | undefined> => {
    turn += 1;
    const message: Saving = { visit, turn, changed: [...onTheWay.values()] };
    return send("rankings", message, isLast).catch(() => undefined);
  };

  function takeWaiting(): void {
    for (const [set, change] of waiting) {
      onTheWay.set(set, change);
    }
    waiting.clear();
  }

  async function sendAll(): Promise<void> {
    while (!signal.aborted && (waiting.size > 0 || onTheWay.size > 0)) {
      takeWaiting();
      const answer = await sendOnTheWay();
      if (signal.aborted) {
        return;
      }
      if (answer?.ok) {
        onTheWay.clear();
        tell("");
      } else if (answer) {
        tell(word("trouble.notSaved", { reason: await answer.text() }));
        return;
      } else {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, millisecondsBetweenTries);
          signal.onabort = () => {
            clearTimeout(timer);
            resolve();
          };
          tell(word("trouble.stopped"));
        });
        signal.onabort = null;
      }
    }
  }

  addEventListener(
    "pagehide",
    () => {
      takeWaiting();
      if (onTheWay.size > 0) {
        void sendOnTheWay(true);
      }
    },
    { signal },
  );

  return {
    save(change: ChangedSet): void {
      waiting.set(change.set, change);
      running ??= sendAll().finally(() => {
        running = undefined;
      });
    },
    dispose: (): void => over.abort(),
    settled: (): Promise<void> => running ?? Promise.resolve(),
  };
}
