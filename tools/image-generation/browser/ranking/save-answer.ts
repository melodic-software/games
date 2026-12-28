import { saveQueue } from "@melodic-software/design-system";

import { send } from "./api-client.ts";
import type { ChangedSet, Saving } from "./messages.ts";
import { word } from "./strings.ts";

const millisecondsBetweenTries = 1000;

/** Sends each change at once. While the program cannot be reached, it keeps the changes and tries again. */
export function openSaving(visit: string, tell: (problem: string) => void) {
  let turn = 0;
  const post = (changed: readonly ChangedSet[], keepalive = false): Promise<Response> => {
    turn += 1;
    const message: Saving = { visit, turn, changed };
    return send("rankings", message, keepalive);
  };
  const queue = saveQueue<ChangedSet>({
    keyOf: (change) => change.set,
    retryMilliseconds: millisecondsBetweenTries,
    retrying: () => tell(word("trouble.stopped")),
    async send(changed, signal) {
      const answer = await post(changed);
      const problem = answer.ok ? "" : await answer.text().catch(() => answer.statusText);
      if (!signal.aborted) {
        tell(answer.ok ? "" : word("trouble.notSaved", { reason: problem }));
      }
      return answer.ok ? "saved" : "stop";
    },
  });

  addEventListener(
    "pagehide",
    () =>
      queue.flush((changed) => {
        void post(changed, true).catch(() => undefined);
      }),
    { signal: queue.signal },
  );

  return { save: queue.give, dispose: queue.dispose, settled: queue.settled };
}
