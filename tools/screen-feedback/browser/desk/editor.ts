import { cap, make, placeBeside, quietKey, say, windowBox } from "@melodic-software/design-system";
import { smallFile } from "@melodic-software/message-composer";

import type { Box } from "../../core/contracts.ts";
import { attachmentsOf } from "../../core/files.ts";
import { type Thread, threadIdOf } from "../../core/log.ts";
import { wordsOf } from "../../core/words.ts";
import { nameOfMark } from "../name-of-mark.ts";
import { rewordingsShown } from "../rewordings-shown.ts";
import { type Desk, type Draft, isAboutPage, type View } from "../slice.ts";
import { word } from "../strings.ts";
import { wordsField } from "../words-field.ts";
import { detailsList } from "./details-list.ts";
import { rewordingFields } from "./rewording-fields.ts";

const gap = 8;
const roomForPin = 18;

export function openEditor(desk: Desk, panel: HTMLElement) {
  const { drafts } = desk;
  const field = wordsField(desk, {
    name: word("editor.comment"),
    takes: (draft) => !isAboutPage(draft),
  });
  const rewordings = rewordingFields(drafts, field.enter);
  const details = detailsList(drafts, {
    takes: (draft) => !isAboutPage(draft),
    send: field.send,
  });
  const oneMore = quietKey({ words: word("editor.oneMore"), icon: "spot" }, () => {
    const isByKey = oneMore.matches(":focus-visible");
    drafts.waitFor("mark");
    desk.session.useTool(tool ?? "point");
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
    rewordings.node,
    make("div", { class: "extras" }, rewordings.key, details.key),
    details.node,
    make(
      "footer",
      {},
      marksKeys,
      cap({ words: word("editor.add"), shortcut: "↵" }, () => void drafts.close(), "small"),
      cap({ words: word("editor.send"), shortcut: "↵" }, () => void field.send(), "small", "go"),
    ),
  );
  let tool: string | undefined;
  let shown: View | undefined;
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
    said.hidden = !known?.thread;
    said.replaceChildren(...(known?.thread?.messages ?? []).map(drawMessage(showFiles)));
  }

  function showFiles({ item }: Message): HTMLElement | undefined {
    const files = attachmentsOf(item).map((one) => desk.files.get(one, () => shown && show(shown)));
    return files.length === 0
      ? undefined
      : make("ul", { class: "files" }, ...files.map((one) => make("li", {}, ...smallFile(one))));
  }

  function stop(): void {
    newSize.disconnect();
    removeEventListener("resize", place);
  }

  function show(view: View): void {
    shown = view;
    const draft = drafts.now();
    tool = view.tool;
    const isHere = draft !== undefined && !isAboutPage(draft);
    node.hidden = !isHere;
    node.toggleAttribute("data-aside", drafts.waitsFor() !== undefined);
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
    rewordings.show();
    details.show();
    place();
  }
  return {
    node,
    show,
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
type Message = Thread["messages"][number];
const drawMessage =
  (filesOf: (message: Message) => HTMLElement | undefined) =>
  (message: Message): HTMLElement =>
    make(
      "li",
      { class: message.by },
      message.by === "agent"
        ? make("b", {}, word(`status.${message.item["sf:status"]}`))
        : undefined,
      message.by === "person"
        ? [wordsOf(message.item), ...rewordingsShown(message.item)].filter(Boolean).join(" · ")
        : wordsOf(message.item),
      filesOf(message),
      message.by === "person" && message.item["sf:missing"]
        ? make("p", { class: "told" }, missingIn(message.item["sf:missing"]))
        : undefined,
    );
const missingIn = (names: readonly string[]): string =>
  word("thread.missing", { names: names.join(", ") });
