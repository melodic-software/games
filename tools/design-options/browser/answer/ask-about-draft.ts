import { cap, make } from "@melodic-software/design-system";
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

/** Shows what another window could not save, and waits until the person says what to do with it. */
export function askAboutDraft(
  { answer }: Draft,
  saved: DesignAnswer,
  hang: (sheet: HTMLElement) => void,
): Promise<Choice> {
  const { promise, resolve } = Promise.withResolvers<Choice>();
  const decide = (choice: Choice): void => {
    sheet.close();
    sheet.remove();
    resolve(choice);
  };
  const time = new Intl.DateTimeFormat(languageNow(), { dateStyle: "medium", timeStyle: "short" });
  const later = cap({ words: word("draft.later"), shortcut: word("key.esc") }, () =>
    decide("later"),
  );
  later.classList.add("last");
  const sheet = make(
    "dialog",
    { class: "sheet draft-sheet", "aria-label": word("draft.name") },
    make("h2", { class: "title" }, word("draft.title")),
    make("p", {}, word("draft.about", { when: time.format(answer.changedAt) })),
    make("div", {}, ...unsavedIn(answer, saved).map(rowOf)),
    make(
      "footer",
      {},
      cap({ words: word("draft.take") }, () => decide("take"), "go"),
      cap({ words: word("draft.drop") }, () => decide("drop")),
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
