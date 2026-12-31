import {
  clamp,
  followDrag,
  make,
  placeBeside,
  say,
  windowBox,
} from "@melodic-software/design-system";
import { smallFile } from "@melodic-software/message-composer";

import { attachmentsOf } from "../../core/files.ts";
import { isAboutRequest, type Thread, threadIdOf } from "../../core/log.ts";
import { calloutsIn } from "../../core/own-targets.ts";
import type { KnownComment } from "../../core/query.ts";
import type { Box } from "../../core/shapes.ts";
import { wordsOf } from "../../core/words.ts";
import { cap, quietKey } from "../keys.ts";
import { nameOfMark, namesOfAnswered } from "../name-of-mark.ts";
import { saidIn } from "../said-in.ts";
import {
  type CalloutsOnPage,
  type CommentKinds,
  type Desk,
  type Draft,
  isAboutPage,
  type View,
} from "../slice.ts";
import { bin, eraser } from "../state-icons.ts";
import { word } from "../strings.ts";
import { wordsField } from "../words-field.ts";
import { keysOfSent, keyToChange } from "./change-sent.ts";
import { detailsList } from "./details-list.ts";
import { kindField } from "./kind-field.ts";
import { rewordingFields } from "./rewording-fields.ts";

const gap = 8;
const roomBesidePin = 10;

interface Around {
  readonly panel: HTMLElement;
  readonly nodeOfCallout: CalloutsOnPage["nodeOf"];
  readonly kindsNow: () => CommentKinds | undefined;
}

export function openEditor(
  desk: Desk<"useTool" | "withdraw">,
  { panel, nodeOfCallout, kindsNow }: Around,
) {
  const { drafts } = desk;
  const field = wordsField(desk, {
    name: word("editor.comment"),
    takes: (draft) => !isAboutPage(draft),
  });
  const kind = kindField({ drafts, kindsNow });
  const rewordings = rewordingFields(drafts, field.enter);
  const details = detailsList(drafts, { takes: (draft) => !isAboutPage(draft), send: field.send });
  const oneMore = quietKey(
    { words: word("editor.oneMore"), icon: "spot", help: word("editor.oneMoreHelp") },
    () => {
      const isByKey = oneMore.matches(":focus-visible");
      drafts.waitFor("mark");
      desk.session.useTool(tool ?? desk.firstTool);
      if (isByKey) {
        oneMore.blur();
      } else {
        field.box.focus();
      }
    },
  );
  const undo = quietKey(
    { words: "", icon: "undo", name: word("marks.undo") },
    () => void drafts.undo(),
  );
  const clear = quietKey({ words: "", icon: eraser, name: word("marks.clear") }, () => {
    drafts.clearMarks();
    if (!drafts.now()) {
      desk.focusPanel();
    }
  });
  const drop = quietKey({ words: "", icon: bin, name: word("write.delete") }, () => {
    drafts.deleteUnsent();
    desk.focusPanel();
  });
  const marksKeys = make("div", { class: "marks-keys" }, oneMore, undo, clear);
  const number = make("b", { class: "number unsent" });
  const title = make("h2", {});
  const answers = make("p", { class: "answers" });
  const said = make("ol", { class: "said" });
  const node = make(
    "section",
    { class: "editor panel takes-hands", role: "dialog", hidden: true },
    make(
      "header",
      {},
      number,
      title,
      drop,
      quietKey({ words: "", icon: "close", name: word("editor.close") }, drafts.dismiss),
    ),
    answers,
    said,
    kind.node,
    field.box.node,
    rewordings.node,
    make("div", { class: "extras" }, rewordings.key, details.key),
    details.node,
    make(
      "footer",
      {},
      marksKeys,
      cap(
        { words: word("editor.add"), shortcut: "↵", help: word("editor.addHelp") },
        () => void drafts.add(),
        "small",
      ),
      cap(
        { words: word("editor.send"), shortcut: "↵", help: word("editor.sendHelp") },
        () => void field.send(),
        "small",
        "go",
      ),
    ),
  );
  let tool: string | undefined;
  let shown: View | undefined;
  let drawn = "";
  const newSize = new ResizeObserver(() => place());
  let putByPerson: { left: number; top: number } | undefined;
  let lastDown = 0;
  followDrag(title, {
    take(event) {
      lastDown = event.clientY;
      const { left, top } = node.getBoundingClientRect();
      putByPerson = { left, top };
    },
    move(right, { clientY }) {
      const { left, top } = node.getBoundingClientRect();
      putByPerson = { left: left + right, top: top + clientY - lastDown };
      lastDown = clientY;
      place();
    },
    release: () => undefined,
  });
  title.addEventListener("mousedown", (event) => event.preventDefault());

  function answeredHere() {
    const { item } = drafts.now() ?? {};
    return item?.motivation === "commenting"
      ? calloutsIn(item)
          .flatMap((id) => nodeOfCallout(id) ?? [])
          .map((one) => one.getBoundingClientRect())
          .filter(({ width }) => width > 0)
      : [];
  }
  function putAt({ left, top }: { readonly left: number; readonly top: number }): void {
    const [mostLeft, mostTop] = [
      innerWidth - node.offsetWidth - gap,
      innerHeight - node.offsetHeight - gap,
    ];
    node.style.maxHeight = `${innerHeight - 2 * gap}px`;
    node.style.left = `${Math.round(clamp(left, gap, Math.max(gap, mostLeft)))}px`;
    node.style.top = `${Math.round(clamp(top, gap, Math.max(gap, mostTop)))}px`;
  }
  function place(): void {
    if (node.hidden) {
      return;
    }
    if (putByPerson) {
      putAt(putByPerson);
      return;
    }
    const { box, arrow, number: pin } = drafts.now()?.where ?? {};
    const { left, top, right, bottom } = panel.getBoundingClientRect();
    const beside = { left, top, right, bottom };
    const roomForPin = Number.parseFloat(getComputedStyle(number).minWidth) + roomBesidePin;
    const things = box
      ? ([
          {
            left: box.x - roomForPin,
            top: box.y - roomForPin,
            right: box.x + box.width + gap,
            bottom: box.y + box.height + gap,
          },
          ...answeredHere(),
          ...(arrow ? [sidesOf(arrow)] : []),
          ...(pin ? [sidesOf(pin)] : []),
          beside,
        ] as const)
      : ([beside] as const);
    placeBeside(node, { things, room: windowBox(), gap });
  }

  function showComment({ comments, state }: View, item: Draft["item"]): void {
    const known = comments.get(threadIdOf(item));
    const comment = item.motivation === "commenting" ? item : known?.comment;
    marksKeys.hidden = item.motivation !== "commenting";
    showNumber(known);
    const question = asksBack({ state }, item) ? word("editor.question") : "";
    say(title, comment ? nameOfMark(comment) : question);
    say(answers, comment ? namesOfAnswered(comment, state) : "");
    answers.hidden = answers.textContent === "";
    const about = question || word("editor.new");
    node.ariaLabel = known ? word("editor.about", { number: known.number }) : about;
    const reply = question || word("editor.reply");
    field.box.rename(item.motivation === "commenting" ? word("editor.comment") : reply);
    showMessages(known, item);
  }
  function showNumber(known: KnownComment | undefined): void {
    number.hidden = !known;
    if (known) {
      say(number, String(known.number));
      number.className = `number ${known.status}`;
    }
  }
  function showMessages(known: KnownComment | undefined, item: Draft["item"]): void {
    const unsent = known?.unsent ?? [];
    const others = unsent.filter(({ id }) => id !== item.id);
    const isElsewhere = new Set([item.id, ...unsent.map(({ id }) => id)]);
    const messages = (known?.thread?.messages ?? []).filter(
      (one) => one.item["sf:status"] !== "withdrawn" && !isElsewhere.has(one.item.id),
    );
    const next = JSON.stringify([threadIdOf(item), messages, others, unsent.length > 0]);
    if (next === drawn) {
      return;
    }
    drawn = next;
    said.hidden = messages.length + others.length === 0;
    said.replaceChildren(
      ...messages.map((one) => {
        const row = drawMessage(showFiles)(one);
        const { box } = field;
        const keys = known && one.by === "person" && keysOfSent(desk, known, { ...one, box });
        row.append(...(keys ? [keys] : []));
        return row;
      }),
      ...others.map((one) =>
        make(
          "li",
          { class: "unsent" },
          make("span", {}, make("b", {}, word("status.unsent")), saidIn(one)),
          showFiles({ item: one }),
          make("span", { class: "keys" }, keyToChange(drafts, one)),
        ),
      ),
    );
  }

  function showFiles({ item }: Pick<Message, "item">): HTMLElement | undefined {
    const files = attachmentsOf(item).map((one) => desk.files.get(one, drawAgain));
    return files.length === 0
      ? undefined
      : make("ul", { class: "files" }, ...files.map((one) => make("li", {}, ...smallFile(one))));
  }
  function drawAgain(): void {
    drawn = "";
    if (shown) {
      show(shown);
    }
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
      undo.disabled = !drafts.canUndo();
      drop.disabled = !drafts.hasUnsent();
      showComment(view, draft.item);
      newSize.observe(node);
      newSize.observe(panel);
      addEventListener("resize", place);
    } else {
      putByPerson = undefined;
      stop();
    }
    kind.show();
    field.show();
    rewordings.show();
    details.show();
    place();
  }
  return { node, show, place, focus: () => field.box.focus(), stop };
}

function asksBack({ state }: Pick<View, "state">, item: Draft["item"]): boolean {
  const thread = state.threads.get(threadIdOf(item));
  return thread !== undefined && isAboutRequest(thread);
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
      message.by === "person" ? saidIn(message.item) : wordsOf(message.item),
      filesOf(message),
      message.by === "person" && message.item["sf:missing"]
        ? make("p", { class: "told" }, missingIn(message.item["sf:missing"]))
        : undefined,
    );
const missingIn = (names: readonly string[]): string =>
  word("thread.missing", { names: names.join(", ") });
