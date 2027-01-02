import {
  type Box,
  make,
  placeBeside,
  say,
  unitOf,
  watchSizes,
  windowBox,
} from "@melodic-software/design-system";

import { type Attachment, attachmentsOf } from "../../core/files.ts";
import { isAboutRequest, type Thread, threadIdOf } from "../../core/log.ts";
import type { KnownComment } from "../../core/query.ts";
import { sidesOf } from "../../core/shapes.ts";
import { textOf } from "../../core/text.ts";
import { keyToFile } from "../file-view/key-to-file.ts";
import { button, quietButton } from "../keys.ts";
import { nameOfMark, namesOfCovered } from "../name-of-mark.ts";
import { saidIn } from "../said-in.ts";
import { type ShownStatus, statusShown } from "../shown-status.ts";
import type { CalloutsOnPage, Desk, Draft, View } from "../slice.ts";
import { bin, eraser, iconOfComment } from "../state-icons.ts";
import { word } from "../strings.ts";
import { momentOf } from "../time.ts";
import { wordsField } from "../words-field.ts";
import { keysOfSent, keyToEdit } from "./change-sent.ts";
import { detailsList } from "./details-list.ts";
import { hideMark } from "./hide-mark.ts";
import { holdFocus } from "./hold-focus.ts";
import { type KindsOffered, kindField } from "./kind-field.ts";
import { hintsIn, windowsIn } from "./own-window.ts";
import { restoreState } from "./restore-state.ts";
import { suggestedEditFields } from "./suggested-edit-fields.ts";
import { suggestedValues } from "./suggested-values.ts";

const gap = 8;
const roomBesidePin = 10;
const leastWidth = 16;

interface Around {
  readonly root: ShadowRoot;
  readonly boxesOfCallouts: CalloutsOnPage["boxes"];
  readonly kinds: KindsOffered;
}

export function openEditor(
  desk: Desk<"useTool" | "withdraw" | "hide">,
  { root, boxesOfCallouts, kinds }: Around,
) {
  const { drafts } = desk;
  const statusNow = ({ status: now }: KnownComment) => statusShown(now, desk);
  const field = wordsField(desk, word("editor.comment"));
  const kind = kindField({ drafts, ...kinds });
  const suggestedEdits = suggestedEditFields(drafts, field.enter);
  const values = suggestedValues(drafts);
  const details = detailsList(drafts, field.send);
  const hiding = hideMark(desk);
  const restoring = restoreState(desk);
  const oneMore = quietButton(
    { words: word("editor.oneMore"), icon: "spot", help: word("editor.oneMoreHelp") },
    () => {
      const isByKey = oneMore.matches(":focus-visible");
      drafts.waitFor("mark");
      desk.session.useTool(tool ?? desk.toolsToMarkWith()[0]?.name);
      if (isByKey) {
        oneMore.blur();
      } else {
        field.box.focus();
      }
    },
  );
  const keyTo = (act: "undo" | "redo"): HTMLButtonElement =>
    quietButton(
      { words: "", icon: act, name: word(`marks.${act}`), help: word(`${act}.help`) },
      () => void drafts[act](),
    );
  const [undo, redo] = [keyTo("undo"), keyTo("redo")];
  const clear = quietButton({ words: "", icon: eraser, name: word("marks.clear") }, () => {
    drafts.clearMarks();
    if (!drafts.now()) {
      desk.focusPanel();
    }
  });
  const drop = quietButton(
    { words: "", icon: bin, name: word("write.delete"), help: word("write.deleteHelp") },
    () => {
      drafts.deleteDraft();
      desk.focusPanel();
    },
  );
  const marksKeys = make("div", { class: "marks-keys" }, oneMore, undo, redo, clear);
  const number = make("b", { class: "badge number", "data-status": "draft" });
  const title = make("h2", {});
  const status = make("span", { class: "status" });
  const answers = make("p", { class: "answers" });
  const said = make("ol", { class: "said" });
  const extras = make("div", { class: "extras" }, suggestedEdits.key, restoring.key, details.key);
  const afterSaid = make("div", { class: "extras" });
  const talk = make(
    "div",
    { class: "talk", role: "region", "aria-label": word("said.title"), tabindex: 0 },
    make("div", {}, said, afterSaid),
  );
  let saidAbout = "";
  const handle = make("div", { class: "name grip" }, number, make("div", {}, title, status));
  handle.addEventListener("mousedown", (event) => event.preventDefault());
  const close = quietButton(
    { words: "", icon: "close", name: word("editor.close") },
    drafts.dismiss,
  );
  const windowKeys = make("div", { class: "keys" }, close);
  const sendNow = button(
    {
      words: word("editor.send"),
      shortcut: word("editor.sendWith.add"),
      help: word("editor.sendHelp"),
    },
    () => void field.send(),
    "small",
    "go",
  );
  sendNow.hidden = !desk.hasReceiver;
  const node = make(
    "section",
    { class: "editor", role: "dialog", hidden: true },
    make("header", {}, handle, drop, windowKeys),
    make(
      "div",
      { class: "editor-body", tabindex: -1 },
      answers,
      talk,
      kind.node,
      field.box.node,
      suggestedEdits.node,
      values.node,
      extras,
      restoring.told,
      details.node,
    ),
    make(
      "footer",
      {},
      marksKeys,
      button(
        {
          words: word("editor.add"),
          shortcut: "↵",
          help: word(desk.hasReceiver ? "editor.addHelp" : "editor.keepHelp"),
        },
        () => void drafts.add(),
        "small",
      ),
      sendNow,
    ),
  );
  const focus = holdFocus(node, field.box.field);
  let tool: string | undefined;
  let shown: View | undefined;
  let drawn = "";
  const newSize = watchSizes(() => place());
  const newPlace = new MutationObserver(() => place());

  const otherWindows = (): readonly HTMLElement[] => windowsIn(root).filter((one) => one !== node);
  function place(): void {
    if (node.hidden || node.dataset.position !== "mark") {
      return;
    }
    const { box, arrow, number: pin } = drafts.now()?.where ?? {};
    const others = otherWindows();
    const [panel = windowBox(), ...windows] = others.map(placeOf);
    const callouts = boxesOfCallouts().map(sidesOf);
    const placesOf = (parts: string): Box[] =>
      others
        .flatMap((one) => [...one.querySelectorAll(parts)])
        .filter((one) => one.checkVisibility())
        .map(placeOf);
    const grips = placesOf(".grip");
    const roomForPin = Number.parseFloat(getComputedStyle(number).minWidth) + roomBesidePin;
    const things = box
      ? ([
          {
            left: box.x - roomForPin,
            top: box.y - roomForPin,
            right: box.x + box.width + gap,
            bottom: box.y + box.height + gap,
          },
          ...callouts,
          ...(arrow ? [sidesOf(arrow)] : []),
          ...(pin ? [sidesOf(pin)] : []),
          panel,
          ...windows,
        ] as const)
      : ([panel, ...windows, ...callouts] as const);
    const unit = unitOf(node);
    const leastHeight = Number(getComputedStyle(node).getPropertyValue("--least-height"));
    const { maxHeight } = node.style;
    placeBeside(node, {
      things,
      room: windowBox(),
      gap,
      grips,
      keys: placesOf(":scope > header button"),
      clear: [panel, ...windows, ...callouts],
      least: { width: leastWidth * unit, height: leastHeight * unit },
    });
    if (node.style.maxHeight !== maxHeight) {
      showWholeFocus();
    }
  }
  function showWholeFocus(): void {
    const focused = root.activeElement;
    if (focused?.matches(":focus-visible") && node.contains(focused)) {
      focused.scrollIntoView({ block: "nearest" });
    }
  }
  node.addEventListener("focusin", showWholeFocus);

  function showComment({ comments, state }: View, item: Draft["item"]): void {
    const known = comments.get(threadIdOf(item));
    const comment = item.motivation === "commenting" ? item : known?.comment;
    marksKeys.hidden = !(desk.hasReceiver && item.motivation === "commenting");
    showNumber(known);
    const question = asksBack({ state }, item) ? word("editor.question") : "";
    say(title, comment ? nameOfMark(comment) : question);
    status.replaceChildren(
      ...(item.motivation === "replying" && known ? statusOf(statusNow(known)) : []),
    );
    say(answers, comment ? namesOfCovered(comment, state) : "");
    answers.hidden = answers.textContent === "";
    const about = question || word("editor.new");
    node.ariaLabel = known ? word("editor.about", { number: known.number }) : about;
    nameField(item, question);
    showMessages(known, item);
  }
  function nameField({ motivation }: Draft["item"], question: string): void {
    if (motivation === "commenting") {
      field.box.rename(word("editor.comment"), word("editor.hint"));
    } else {
      field.box.rename(question || word("editor.reply"));
    }
  }
  function showNumber(known: KnownComment | undefined): void {
    number.hidden = !known;
    if (known) {
      say(number, String(known.number));
      number.dataset.status = statusNow(known);
    }
  }
  function showMessages(known: KnownComment | undefined, item: Draft["item"]): void {
    const written = known?.drafts ?? [];
    const others = written.filter(({ id }) => id !== item.id);
    const isElsewhere = new Set([item.id, ...written.map(({ id }) => id)]);
    const messages = (known?.thread?.messages ?? []).filter(
      (one) => one.item["sf:status"] !== "withdrawn" && !isElsewhere.has(one.item.id),
    );
    const next = JSON.stringify([threadIdOf(item), messages, others, written.length > 0]);
    if (next === drawn) {
      return;
    }
    drawn = next;
    if (saidAbout !== item.id) {
      saidAbout = item.id;
      talk.scrollTop = 0;
    }
    said.hidden = messages.length + others.length === 0;
    said.replaceChildren(
      ...messages.map((one) => {
        const row = drawMessage(showFiles)(one);
        const { box } = field;
        const keys = known && one.by === "user" && keysOfSent(desk, known, { ...one, box });
        row.append(...(keys ? [keys] : []));
        return row;
      }),
      ...others.map((one) =>
        make(
          "li",
          { class: "draft" },
          make("small", {}, `${word("said.you")} · ${word("status.draft")}`),
          make("p", {}, saidIn(one)),
          showFiles({ item: one }),
          make("span", { class: "keys" }, keyToEdit(drafts, one)),
        ),
      ),
    );
  }

  function showFiles({ item }: Pick<Message, "item">): HTMLElement | undefined {
    const all = attachmentsOf(item);
    const draw = (one: Attachment, at: number): HTMLElement => {
      const open = (): void => desk.viewFiles(all, at);
      return make("li", {}, keyToFile(desk.files.get(one, drawAgain), open));
    };
    return all.length === 0 ? undefined : make("ul", { class: "files" }, ...all.map(draw));
  }
  function drawAgain(): void {
    drawn = "";
    if (shown) {
      show(shown);
    }
  }

  function stop(): void {
    focus.end();
    newSize.disconnect();
    newPlace.disconnect();
    removeEventListener("resize", place);
  }

  function watchAround(): void {
    for (const one of [node, ...hintsIn(root)]) {
      newSize.observe(one);
    }
    for (const one of otherWindows()) {
      newSize.observe(one);
      newPlace.observe(one, { attributeFilter: ["style", "data-position"] });
    }
  }
  function show(view: View): void {
    shown = view;
    const draft = drafts.now();
    tool = view.tool;
    node.hidden = draft === undefined;
    node.toggleAttribute("data-aside", drafts.waitsFor() !== undefined);
    if (draft) {
      focus.begin();
      const { enter } = view.settings.now;
      node.dataset.enter = enter;
      say(sendNow.querySelector("kbd") ?? sendNow, word(`editor.sendWith.${enter}`));
      oneMore.hidden = desk.toolsToMarkWith().length === 0;
      undo.disabled = !drafts.canUndo();
      redo.disabled = !drafts.canRedo();
      drop.disabled = !drafts.isDraft();
      drop.hidden = drop.disabled && draft.item.motivation === "replying";
      showComment(view, draft.item);
      hiding.show(view, draft.item);
      const row = draft.item.motivation === "replying" ? afterSaid : extras;
      restoring.show(view, draft.item);
      if (hiding.keys.some(({ parentNode }) => parentNode !== row)) {
        row.append(restoring.key, ...hiding.keys);
      }
      talk.hidden = said.hidden;
      watchAround();
      addEventListener("resize", place);
    } else {
      stop();
    }
    kind.show();
    field.show();
    suggestedEdits.show();
    values.show();
    details.show();
    place();
  }
  return {
    node,
    handle,
    windowKeys,
    show,
    place,
    focus: () => field.box.focus(),
    takeFiles: field.box.takeFiles,
    stop,
  };
}

function asksBack({ state }: Pick<View, "state">, item: Draft["item"]): boolean {
  const thread = state.threads.get(threadIdOf(item));
  return thread !== undefined && isAboutRequest(thread);
}
function placeOf(element: Element): Box {
  const { left, top, right, bottom } = element.getBoundingClientRect();
  return { left, top, right, bottom };
}
type Message = Thread["messages"][number];
const drawMessage =
  (filesOf: (message: Message) => HTMLElement | undefined) =>
  (message: Message): HTMLElement =>
    make(
      "li",
      { class: message.by },
      make(
        "small",
        {},
        `${word(message.by === "agent" ? "thread.agent" : "said.you")} · ${momentOf(message.item.created)}`,
      ),
      make("p", {}, wordsOf(message)),
      filesOf(message),
      message.by === "user" && message.item["sf:missingFiles"]
        ? make("p", { class: "told" }, missingIn(message.item["sf:missingFiles"]))
        : undefined,
    );
const statusOf = (status: ShownStatus): (Element | string)[] => [
  iconOfComment(status),
  word(`status.${status}`),
];
const wordsOf = ({ by, item }: Message): string =>
  by === "user" ? saidIn(item) : textOf(item) || word(`status.${item["sf:status"]}`);
const missingIn = (names: readonly string[]): string =>
  word("thread.missing", { names: names.join(", ") });
