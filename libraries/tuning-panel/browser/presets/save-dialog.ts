import { button, make, reasonOf, say, withinTime } from "@melodic-software/design-system";
import type { ValueBook } from "@melodic-software/tuning-values/value-store.ts";

import { word } from "../strings.ts";
import type { PresetStore } from "./preset-store.ts";

const milliseconds = 8000;
const closesAfter = 500;

interface Given {
  readonly book: ValueBook;
  readonly subjectNow: () => string;
}

/** Asks for a name and saves the values in use under it. The words stay when saving fails. */
export function saveSheet({ book, subjectNow }: Given, store: PresetStore) {
  const input = make("input", { class: "field", "aria-label": word("save.name") });
  const told = make("p", { class: "save-told", role: "status" });
  const save = button(
    { words: word("save.save"), shortcut: word("key.enter") },
    () => undefined,
    "go",
  );
  save.type = "submit";
  const title = make("h2", { class: "title" });
  const form = make(
    "form",
    { method: "dialog" },
    title,
    make("label", { class: "save-name" }, word("save.name"), input),
    told,
    make(
      "footer",
      {},
      button({ words: word("save.cancel"), shortcut: word("key.escape") }, () => node.close()),
      save,
    ),
  );
  const node = make(
    "dialog",
    { class: "sheet save-sheet", "aria-label": word("save.title") },
    form,
  );
  function check(): void {
    const { length } = input.value.trim();
    const isTooLong = length > store.longestName;
    save.disabled = length === 0 || isTooLong;
    told.classList.toggle("problem", isTooLong);
    say(told, isTooLong ? word("save.tooLong", { most: store.longestName, count: length }) : "");
  }
  input.addEventListener("input", check);
  node.addEventListener("keydown", (event) => event.stopPropagation());
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const subject = subjectNow();
    const name = input.value.trim();
    save.disabled = true;
    say(told, word("save.saving"));
    told.classList.remove("problem");
    try {
      const sent = book.sending(subject);
      const preset = { name, values: book.valuesOf(subject, sent.slot) };
      await withinTime({ milliseconds }, () => store.save(subject, preset));
      book.keepAs(subject, name, sent);
      say(told, word("save.saved"));
      setTimeout(() => node.close(), closesAfter);
    } catch (error) {
      save.disabled = false;
      told.classList.add("problem");
      say(told, word("save.failed", { reason: reasonOf(error) }));
    }
  });
  return {
    node,
    open(): void {
      const subject = subjectNow();
      say(title, word("save.titleOf", { subject: book.titleOf(subject) }));
      input.value = book.nameOf(subject, book.activeOf(subject));
      check();
      node.showModal();
      input.focus();
      input.select();
    },
  };
}
