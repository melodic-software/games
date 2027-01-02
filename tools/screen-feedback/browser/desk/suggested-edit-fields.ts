import { isEnterToSend, make } from "@melodic-software/design-system";

import type { Comment } from "../../core/generated/feedback-log.ts";
import { suggestedEditsOf, withSuggestedEdit, wordsToReplace } from "../../core/suggested-edit.ts";
import { quietButton } from "../keys.ts";
import type { Drafts } from "../slice.ts";
import { word } from "../strings.ts";

interface Wanted {
  readonly id: string;
  readonly from: string;
  readonly to: string;
}
interface Row {
  readonly node: HTMLElement;
  readonly field: HTMLTextAreaElement;
}
const pencil = {
  name: "suggested-edit",
  lines: "M3 13l.7-2.9L10.8 3l2.2 2.2-7.1 7.1zM9.4 4.4l2.2 2.2",
};

export function suggestedEditFields(drafts: Drafts, enter: (isToSend: boolean) => void) {
  const rows = new Map<string, Row>();
  let opened: string | undefined;
  const node = make("div", { class: "suggested-edits" });
  node.addEventListener("mousedown", (event) => {
    if (event.target instanceof Element && !event.target.closest("button, textarea")) {
      event.preventDefault();
    }
  });
  const key = quietButton(
    { words: word("suggestedEdit.suggest"), name: word("suggestedEdit.name"), icon: pencil },
    () => {
      opened = current();
      show();
      const field = opened === undefined ? undefined : rows.get(opened)?.field;
      field?.focus();
      field?.select();
    },
  );

  const comment = (): Comment | undefined => {
    const { item } = drafts.now() ?? {};
    return item?.motivation === "commenting" ? item : undefined;
  };
  function current(): string | undefined {
    const { target: all = [] } = comment() ?? {};
    const isAt = drafts.now()?.target;
    const target = all.find(({ id }) => id === isAt) ?? all.at(-1);
    return target && wordsToReplace(target) !== undefined ? target.id : undefined;
  }
  function change(target: string, to: string | undefined): void {
    const item = comment();
    if (item) {
      drafts.revise(withSuggestedEdit(item, { target, to }));
    }
  }
  function build(target: string, from: string): Row {
    const field = make("textarea", { class: "field writing-field", rows: 1 });
    field.ariaLabel = word("suggestedEdit.new");
    field.value = from;
    field.addEventListener("input", () => {
      opened = target;
      change(target, field.value);
    });
    field.addEventListener("keydown", (event) => {
      if (isEnterToSend(event)) {
        event.preventDefault();
        enter(event.ctrlKey || event.metaKey);
      }
    });
    const drop = quietButton(
      { words: "", icon: "close", name: word("suggestedEdit.remove") },
      () => {
        opened = undefined;
        change(target, undefined);
        show();
      },
    );
    const old = make("s", {}, from);
    return { field, node: make("div", { class: "suggested-edit" }, old, drop, field) };
  }

  function wanted(): Wanted[] {
    const item = comment();
    const known = new Map(item ? suggestedEditsOf(item).map(({ target, to }) => [target, to]) : []);
    return (item?.target ?? []).flatMap((target) => {
      const from = wordsToReplace(target);
      const isShown = known.has(target.id) || target.id === opened;
      return isShown && from !== undefined
        ? [{ id: target.id, from, to: known.get(target.id) ?? from }]
        : [];
    });
  }
  function keepRows(all: readonly Wanted[]): void {
    if (all.length !== rows.size || !all.every(({ id }) => rows.has(id))) {
      const before = new Map(rows);
      rows.clear();
      for (const { id, from } of all) {
        rows.set(id, before.get(id) ?? build(id, from));
      }
      node.replaceChildren(...[...rows.values()].map((row) => row.node));
    }
  }
  function show(): void {
    const all = wanted();
    keepRows(all);
    for (const { id, to } of all) {
      const { field } = rows.get(id) ?? {};
      if (field && field.value !== to) {
        field.value = to;
      }
    }
    node.hidden = rows.size === 0;
    const next = current();
    key.hidden = next === undefined || rows.has(next);
  }
  return { key, node, show };
}
