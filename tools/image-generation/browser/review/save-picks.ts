import { type Drafts, saving } from "@melodic-software/design-system";

import { savePick } from "./api-client.ts";
import { dropDraft, keepDraft } from "./drafts.ts";
import { isFinished, judgmentOf, type Round } from "./session.ts";

const typingPause = 450;

export function openKeeping(drafts: Drafts) {
  const unsaved = new Set<Round>();
  async function sendAll(): Promise<void> {
    for (const round of [...unsaved]) {
      const now = { name: round.name, ...judgmentOf(round) };
      unsaved.delete(round);
      try {
        await savePick(round.name, now);
        dropDraft(drafts, now);
      } catch (error) {
        unsaved.add(round);
        throw error;
      }
    }
  }
  const keeper = saving<undefined>({ send: sendAll });
  return {
    node: keeper.node,
    dispose: () => keeper.dispose(),
    sendAll,
    showFor(round: Round): void {
      keeper.node.hidden = !isFinished(round) && keeper.state !== "failed";
    },
    keep(round: Round): void {
      keepDraft(drafts, round);
      if (isFinished(round)) {
        unsaved.add(round);
        keeper.give(undefined, typingPause);
      } else {
        unsaved.delete(round);
      }
    },
  };
}
