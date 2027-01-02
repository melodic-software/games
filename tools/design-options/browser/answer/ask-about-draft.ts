import { button, make } from "@melodic-software/design-system";
import { languageNow } from "@melodic-software/localization";

import type { DesignAnswer } from "../../core/answer.ts";
import { word } from "../strings.ts";
import { type Draft, type Unsaved, unsavedIn } from "./merge-draft.ts";

export type Choice = "take" | "drop" | "later";

const rowOf = ({ where, said, saved }: Unsaved): HTMLElement =>
  make(
    "div",
    { class: "unsaved" },
    make("h3", {}, where),
    make("p", { class: "unsaved-words" }, said),
    saved
      ? make("p", { class: "saved-words" }, make("b", {}, word("draft.saved")), " ", saved)
      : undefined,
  );

interface Given {
  readonly draft: Draft;
  readonly saved: DesignAnswer;
  readonly isAgain: boolean;
  readonly hang: (sheet: HTMLElement) => void;
}

/** Shows what another window could not save, and waits until the person says what to do with it. */
export function askAboutDraft({ draft, saved, isAgain, hang }: Given): Promise<Choice> {
  const { answer } = draft;
  const { promise, resolve } = Promise.withResolvers<Choice>();
  const decide = (choice: Choice): void => {
    sheet.close();
    sheet.remove();
    resolve(choice);
  };
  const time = new Intl.DateTimeFormat(languageNow(), { dateStyle: "medium", timeStyle: "short" });
  const later = button({ words: word("draft.later"), shortcut: word("key.esc") }, () =>
    decide("later"),
  );
  later.classList.add("last");
  const sheet = make(
    "dialog",
    { class: "sheet draft-sheet", "aria-label": word("draft.name") },
    make("h2", { class: "title" }, word("draft.title")),
    isAgain ? make("p", {}, make("b", {}, word("draft.more"))) : undefined,
    make("p", {}, word("draft.about", { when: time.format(answer.changedAt) })),
    make("div", {}, ...unsavedIn(answer, saved).map(rowOf)),
    make(
      "footer",
      {},
      button({ words: word("draft.take") }, () => decide("take"), "go"),
      button({ words: word("draft.drop") }, () => decide("drop")),
      later,
    ),
  );
  sheet.addEventListener("cancel", (event) => {
    event.preventDefault();
    decide("later");
  });
  hang(sheet);
  sheet.showModal();
  return promise;
}
