import { button, make, say, setLatched, setWords } from "@melodic-software/design-system";

import { type AnsweredOption, type Verdict, verdicts } from "../../core/answer.ts";
import { markOf, pageKey } from "../../core/marks.ts";
import { type PlannedOption, type PlannedQuestion, wordsAt } from "../../core/plan.ts";
import { openMoments } from "../options/moment-picker.ts";
import { word } from "../strings.ts";
import { putWords, wordsField } from "./text-area.ts";

interface Given {
  readonly choose: (verdict: Verdict) => void;
  readonly write: (words: string) => void;
  readonly keep: (words: string) => void;
  readonly showMoment: (moment: string) => void;
  readonly next: () => void;
}
interface PanelState {
  readonly question: PlannedQuestion;
  readonly option: PlannedOption;
  readonly own: AnsweredOption | undefined;
  readonly moment: string | undefined;
  readonly nextWords: string;
}

function clickHint({ shows }: PlannedOption): string {
  const kinds = new Set(shows.map(({ kind }) => kind));
  const [only = "mixed"] = kinds;
  return word(`answer.click.${kinds.size > 1 ? "mixed" : only}`);
}

const labeled = (
  { words, key }: { readonly words: string; readonly key: string },
  field: HTMLElement,
  note: HTMLElement,
): HTMLElement =>
  make(
    "label",
    { class: "labeled" },
    make("span", {}, words, make("kbd", {}, key)),
    make("span", { class: "field-area" }, field),
    note,
  );

/** Where a person answers for one option. It takes a place beside the pictures. */
export function openPanel({ choose, write, keep, showMoment, next }: Given) {
  const number = make("span", { class: "badge number" });
  const name = make("h1", { class: "title" });
  const about = make("p", { class: "about" });
  const doubt = make("strong");
  const moments = openMoments(showMoment);
  const asks = make("h2");
  const verdictButtons = verdicts.map((verdict) => {
    const { key, icon } = markOf[verdict];
    const node = button({ words: word(`verdict.${verdict}`), shortcut: key, icon }, () =>
      choose(verdict),
    );
    node.classList.add("verdict");
    node.dataset["verdict"] = verdict;
    return { verdict, node };
  });
  const row = make(
    "div",
    { class: "verdicts", role: "group" },
    ...verdictButtons.map(({ node }) => node),
  );
  const asked = make("div", { class: "asked" }, asks, row);
  const field = wordsField({ "aria-label": word("answer.words") }, write);
  const keepField = wordsField(
    { "aria-label": word("answer.keep"), placeholder: word("answer.keep.hint") },
    keep,
  );
  const hint = make("small");
  const spots = make("p", { class: "places" });
  const preparing = make("p", { class: "preparing", role: "status" });
  const nextKey = button({ words: "", shortcut: word("key.enter") }, next, "go");
  const node = make(
    "section",
    { class: "answer panel takes-hands", "aria-label": word("answer.yours") },
    make("header", {}, number, name, moments.node),
    about,
    asked,
    make(
      "div",
      { class: "two-fields" },
      labeled({ words: word("answer.words"), key: pageKey.write }, field, hint),
      labeled(
        { words: word("answer.keep"), key: pageKey.keep },
        keepField,
        make("small", {}, word("answer.keep.does")),
      ),
    ),
    make("footer", {}, spots, make("span", { class: "next" }, nextKey)),
  );

  return {
    node,
    write: () => field.focus({ preventScroll: true }),
    keep: () => keepField.focus({ preventScroll: true }),
    showPreparing(words: string | undefined): void {
      if (words === undefined) {
        preparing.remove();
      } else {
        say(preparing, words);
        if (!preparing.parentNode) {
          spots.after(preparing);
        }
      }
    },
    show({ question, option, own, moment, nextWords }: PanelState): void {
      const { isToday } = option;
      say(number, String(question.options.indexOf(option) + 1));
      say(name, option.name);
      say(doubt, option.doubt && word("answer.risk", { doubt: option.doubt }));
      about.replaceChildren(`${wordsAt(option, moment)} `, doubt);
      moments.show(question, moment, option);
      asked.hidden = isToday;
      say(asks, question.asks);
      row.setAttribute("aria-label", question.asks);
      for (const { verdict, node: one } of verdictButtons) {
        setLatched(one, own?.verdict === verdict);
      }
      field.placeholder = word(
        isToday ? "answer.askToday" : `answer.ask.${own?.verdict ?? "open"}`,
      );
      putWords(field, own?.words ?? "");
      putWords(keepField, own?.keep ?? "");
      say(hint, clickHint(option));
      const count = own?.spots.length ?? 0;
      say(spots, count === 0 ? "" : word("answer.spots", { count }));
      setWords(nextKey, nextWords);
      nextKey.classList.toggle("go", isToday || own?.verdict !== null);
    },
  };
}
