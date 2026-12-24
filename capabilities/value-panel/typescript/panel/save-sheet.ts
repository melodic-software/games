import { cap, make, reasonOf, say, withinTime } from "@melodic-software/screen-parts";

import { word } from "../words/own.ts";
import type { PanelState, SetStore } from "./panel-parts.ts";

const milliseconds = 8000;
const closesAfter = 500;

/** Asks for a name and saves the set in use under it. The words stay when saving fails. */
export function saveSheet(state: PanelState, store: SetStore) {
  const { book } = state;
  const input = make("input", { class: "field", "aria-label": word("save.name") });
  const told = make("p", { class: "save-told", role: "status" });
  const save = cap(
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
      cap({ words: word("save.cancel"), shortcut: word("key.escape") }, () => node.close()),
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
    const { subject } = state;
    const name = input.value.trim();
    save.disabled = true;
    say(told, word("save.saving"));
    told.classList.remove("problem");
    try {
      const sent = book.sending(subject);
      const set = { name, values: book.valuesOf(subject) };
      await withinTime({ milliseconds }, () => store.save(subject, set));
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
      const { subject } = state;
      say(title, word("save.titleOf", { subject: book.titleOf(subject) }));
      input.value = book.nameOf(subject, book.activeOf(subject));
      check();
      node.showModal();
      input.focus();
      input.select();
    },
  };
}
