import { button, keepDrafts, make, openScreen, reasonOf } from "@melodic-software/design-system";
import { languageNow } from "@melodic-software/localization";

import { askOpening, askResult, finish } from "./api-client.ts";
import { ending } from "./confirmation-page.ts";
import { withDraft } from "./drafts.ts";
import { openLenses } from "./lenses.ts";
import type { NamedRound } from "./messages.ts";
import { namesTable } from "./names-table.ts";
import { picking } from "./picking.ts";
import { word } from "./strings.ts";

const screen = openScreen({
  name: "choose-pictures",
  styles: [new URL("./page.css", import.meta.url).href],
});
const drafts = keepDrafts("choose-pictures ");
let page: HTMLElement | undefined;
let judging: ReturnType<typeof picking> | undefined;

function put(next: HTMLElement, title: string): void {
  document.title = title;
  page?.remove();
  page = next;
  screen.add(next);
}

function putTrouble(title: string, words: string): void {
  const again = { words: word("trouble.again"), icon: "reset" } as const;
  put(
    make(
      "main",
      { class: "message" },
      make("h1", { class: "title" }, title),
      make("p", {}, words),
      button(again, () => location.reload(), "go"),
    ),
    title,
  );
}

async function end(rounds: readonly NamedRound[]): Promise<void> {
  const last = await ending(rounds);
  try {
    judging?.dispose();
    await finish();
  } catch {
    putTrouble(word("trouble.stopped"), word("trouble.savedBefore"));
    return;
  }
  put(last, word("title.finished"));
  last.focus({ preventScroll: true });
}

async function showNames(): Promise<void> {
  const rounds = await askResult();
  const judged = page;
  const names = namesTable({
    rounds,
    back: () => {
      stopListening();
      names.dispose();
      if (judged) {
        put(judged, word("title.picking"));
      }
    },
    finish: () => {
      stopListening();
      names.dispose();
      void end(rounds);
    },
  });
  put(names.node, word("title.names"));
  const stopListening = screen.listen(names.keys);
  names.focus();
}

document.documentElement.lang = languageNow();
try {
  const { rounds, lenses } = await askOpening();
  const lensesFor = await openLenses(lenses);
  await screen.ready;
  const judged = rounds.map((round) => withDraft(drafts, round));
  judging = picking({ screen, drafts, rounds: judged, lensesFor, showNames });
  put(judging.node, word("title.picking"));
} catch (error) {
  putTrouble(word("trouble.notRead"), word("trouble.startAgain", { reason: reasonOf(error) }));
}
