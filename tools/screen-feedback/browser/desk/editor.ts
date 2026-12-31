import {
  cap,
  clamp,
  followDrag,
  make,
  placeBeside,
  quietKey,
  say,
  windowBox,
} from "@melodic-software/design-system";

import type { Box } from "../../core/contracts.ts";
import { type Thread, threadIdOf } from "../../core/log.ts";
import { calloutsIn } from "../../core/own-targets.ts";
import { wordsOf } from "../../core/words.ts";
import { nameOfMark, namesOfAnswered } from "../name-of-mark.ts";
import type { CalloutsOnPage } from "../own-things.ts";
import { type Desk, type Draft, isAboutPage, type View } from "../slice.ts";
import { word } from "../strings.ts";
import { wordsField } from "../words-field.ts";

const gap = 8;
const roomForPin = 18;

interface Around {
  readonly panel: HTMLElement;
  readonly nodeOfCallout: CalloutsOnPage["nodeOf"];
}

export function openEditor(desk: Desk, { panel, nodeOfCallout }: Around) {
  const { drafts } = desk;
  const field = wordsField(desk, {
    name: word("editor.comment"),
    takes: (draft) => !isAboutPage(draft),
  });
  const oneMore = quietKey({ words: word("editor.oneMore"), icon: "spot" }, () => {
    const isByKey = oneMore.matches(":focus-visible");
    drafts.joinNext(true);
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
      quietKey({ words: "", icon: "close", name: word("editor.close") }, () => void drafts.close()),
    ),
    answers,
    said,
    field.box.node,
    make(
      "footer",
      {},
      marksKeys,
      cap({ words: word("editor.add"), shortcut: "↵" }, () => void drafts.close(), "small"),
      cap({ words: word("editor.send"), shortcut: "↵" }, () => void field.send(), "small", "go"),
    ),
  );
  let tool: string | undefined;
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
  function place(): void {
    const { box, arrow } = drafts.now()?.where ?? {};
    const { left, top, right, bottom } = panel.getBoundingClientRect();
    const beside = { left, top, right, bottom };
    if (putByPerson && !node.hidden) {
      const [mostLeft, mostTop] = [
        innerWidth - node.offsetWidth - gap,
        innerHeight - node.offsetHeight - gap,
      ];
      node.style.maxHeight = `${innerHeight - 2 * gap}px`;
      node.style.left = `${Math.round(clamp(putByPerson.left, gap, Math.max(gap, mostLeft)))}px`;
      node.style.top = `${Math.round(clamp(putByPerson.top, gap, Math.max(gap, mostTop)))}px`;
    } else if (!node.hidden) {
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
            beside,
          ] as const)
        : ([beside] as const);
      placeBeside(node, { things, room: windowBox(), gap });
    }
  }

  function showComment({ comments, state }: View, item: Draft["item"]): void {
    const known = comments.get(threadIdOf(item));
    const comment = item.motivation === "commenting" ? item : known?.comment;
    marksKeys.hidden = item.motivation !== "commenting";
    number.hidden = !known;
    if (known) {
      say(number, String(known.number));
      number.className = `number ${known.status}`;
    }
    say(title, comment ? nameOfMark(comment) : "");
    say(answers, comment ? namesOfAnswered(comment, state) : "");
    answers.hidden = answers.textContent === "";
    node.ariaLabel = known ? word("editor.about", { number: known.number }) : word("editor.new");
    field.box.rename(word(item.motivation === "commenting" ? "editor.comment" : "editor.reply"));
    said.hidden = !known?.thread;
    said.replaceChildren(...(known?.thread?.messages ?? []).map(drawMessage));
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
      node.toggleAttribute("data-aside", drafts.isWaitingForMark());
      if (isHere) {
        node.dataset.enter = view.settings.now.enter;
        showComment(view, draft.item);
        newSize.observe(node);
        newSize.observe(panel);
        addEventListener("resize", place);
      } else {
        putByPerson = undefined;
        stop();
      }
      field.show();
      place();
    },
    place,
    focus: () => field.box.focus(),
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
