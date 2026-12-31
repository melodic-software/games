import { cap, make, placeBeside, quietKey, say, windowBox } from "@melodic-software/design-system";

import type { Box } from "../../core/contracts.ts";
import { type Thread, threadIdOf } from "../../core/log.ts";
import { wordsOf } from "../../core/words.ts";
import { nameOfMark } from "../name-of-mark.ts";
import { type Desk, type Draft, isAboutPage, type View } from "../slice.ts";
import { word } from "../strings.ts";
import { wordsField } from "../words-field.ts";
import { keysOfSent, keyToChange } from "./change-sent.ts";

const gap = 8;
const roomForPin = 18;

/** Stands beside the mark that the person writes about, or beside the panel for a comment that has none here. */
export function openEditor(desk: Desk, panel: HTMLElement) {
  const { drafts } = desk;
  const field = wordsField(desk, {
    name: word("editor.comment"),
    takes: (draft) => !isAboutPage(draft),
  });
  const oneMore = quietKey({ words: word("editor.oneMore"), icon: "spot" }, () => {
    const isByKey = oneMore.matches(":focus-visible");
    drafts.joinNext(true);
    desk.session.useTool(tool ?? "point");
    // Why: with keys the arrows have to move the mark. Otherwise words that are dictated still come here.
    if (isByKey) {
      oneMore.blur();
    } else {
      field.box.focus();
    }
  });
  const marksKeys = make(
    "div",
    { class: "marks-keys" },
    oneMore,
    quietKey({ words: "", icon: "undo", name: word("editor.undoMark") }, () => drafts.undoMark()),
  );
  const number = make("b", { class: "number unsent" });
  const title = make("h2", {});
  const said = make("ol", { class: "said" });
  const node = make(
    "section",
    { class: "editor panel takes-hands", role: "dialog", hidden: true },
    make(
      "header",
      {},
      number,
      title,
      quietKey({ words: "", icon: "close", name: word("editor.close") }, () => void drafts.close()),
    ),
    said,
    field.box.node,
    make(
      "footer",
      {},
      marksKeys,
      cap({ words: word("editor.add"), shortcut: "↵" }, () => void drafts.add(), "small"),
      cap({ words: word("editor.send"), shortcut: "↵" }, () => void field.send(), "small", "go"),
    ),
  );
  let tool: string | undefined;
  let shown = "";
  const newSize = new ResizeObserver(() => place());

  function place(): void {
    const { box, arrow } = drafts.now()?.where ?? {};
    const { left, top, right, bottom } = panel.getBoundingClientRect();
    const beside = { left, top, right, bottom };
    if (!node.hidden) {
      const things = box
        ? ([
            {
              left: box.x - roomForPin,
              top: box.y - roomForPin,
              right: box.x + box.width + gap,
              bottom: box.y + box.height + gap,
            },
            ...(arrow ? [sidesOf(arrow)] : []),
            beside,
          ] as const)
        : ([beside] as const);
      placeBeside(node, { things, room: windowBox(), gap });
    }
  }

  function showComment({ comments }: View, item: Draft["item"]): void {
    const known = comments.get(threadIdOf(item));
    const comment = item.motivation === "commenting" ? item : known?.comment;
    marksKeys.hidden = item.motivation !== "commenting";
    number.hidden = !known;
    if (known) {
      say(number, String(known.number));
      number.className = `number ${known.status}`;
    }
    say(title, comment ? nameOfMark(comment) : "");
    node.ariaLabel = known ? word("editor.about", { number: known.number }) : word("editor.new");
    field.box.rename(word(item.motivation === "commenting" ? "editor.comment" : "editor.reply"));
    const unsent = known?.unsent ?? [];
    const others = unsent.filter(({ id }) => id !== item.id);
    const isElsewhere = new Set([item.id, ...unsent.map(({ id }) => id)]);
    const messages = (known?.thread?.messages ?? []).filter(
      (one) => one.item["sf:status"] !== "withdrawn" && !isElsewhere.has(one.item.id),
    );
    const next = JSON.stringify([threadIdOf(item), messages, others, unsent.length > 0]);
    if (next === shown) {
      return;
    }
    // Why: a key that is drawn anew loses the focus.
    shown = next;
    said.hidden = messages.length + others.length === 0;
    said.replaceChildren(
      ...messages.map((one) => {
        const row = drawMessage(one);
        const { box } = field;
        const keys = known && one.by === "person" && keysOfSent(desk, known, { ...one, box });
        row.append(...(keys ? [keys] : []));
        return row;
      }),
      ...others.map((one) =>
        make(
          "li",
          { class: "unsent" },
          make("span", {}, make("b", {}, word("status.unsent")), wordsOf(one)),
          make("span", { class: "keys" }, keyToChange(drafts, one)),
        ),
      ),
    );
  }

  function stop(): void {
    newSize.disconnect();
    removeEventListener("resize", place);
  }

  return {
    node,
    show(view: View): void {
      const draft = drafts.now();
      tool = view.tool;
      const isHere = draft !== undefined && !isAboutPage(draft);
      node.hidden = !isHere;
      // Why: what the person wants to mark next can be under the editor.
      node.toggleAttribute("data-aside", drafts.isWaitingForMark());
      if (isHere) {
        node.dataset.enter = view.settings.now.enter;
        showComment(view, draft.item);
        newSize.observe(node);
        newSize.observe(panel);
        addEventListener("resize", place);
      } else {
        stop();
      }
      field.show();
      place();
    },
    place,
    stop,
  };
}

const sidesOf = ({ x, y, width, height }: Box) => ({
  left: x,
  top: y,
  right: x + width,
  bottom: y + height,
});
const drawMessage = ({ by, item }: Thread["messages"][number]): HTMLElement =>
  make(
    "li",
    { class: by },
    by === "agent" ? make("b", {}, word(`status.${item["sf:status"]}`)) : undefined,
    wordsOf(item),
  );
