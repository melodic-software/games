import type { Some } from "./annotation.ts";
import type { Action } from "./generated/feedback-log.ts";

export type Seen =
  | { readonly type: "action"; readonly action: Action }
  | { readonly type: "modifier-down"; readonly key: string; readonly at: string }
  | { readonly type: "modifier-up" }
  | { readonly type: "private" };

export function actionRecorder(note: (actions: Some<Action>) => void): (seen: Seen) => void {
  let held: Action[] = [];
  let lastKey: string | undefined;
  return (seen) => {
    if (seen.type === "modifier-down") {
      if (seen.key !== lastKey) {
        held.push({ action: "key", key: seen.key, at: seen.at });
        lastKey = seen.key;
      }
      return;
    }
    const action = seen.type === "action" ? [seen.action] : [];
    const isHeldPartOfKey = action[0]?.action === "key";
    const before = seen.type === "private" || isHeldPartOfKey ? [] : held;
    held = [];
    lastKey = undefined;
    const [first, ...rest] = [...before, ...action];
    if (first) {
      note([first, ...rest]);
    }
  };
}
