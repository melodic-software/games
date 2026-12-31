import { icon, lever, make } from "@melodic-software/design-system";

import type { Change, Said, Settings } from "#core/answering.ts";
import type { AskByKind } from "#core/request-kinds/kind.ts";

import { word } from "../../strings.ts";
import type { AskActs, AskView, ViewOfKind } from "./ask-view.ts";
import { ownWords } from "./own-words.ts";

type WithOptions = AskByKind["one" | "some"];
type Option = WithOptions["of"][number];
type Look = "lever" | "caps" | "list";

const mostSideBySide = 4;
const lettersSideBySide = 36;

const lookOf = ({ kind, of }: WithOptions): Look => {
  const letters = of.map(({ words }) => words).join("").length;
  if (of.length > mostSideBySide || letters > lettersSideBySide) {
    return "list";
  }
  return kind === "one" && of.some(({ sets }) => sets) ? "lever" : "caps";
};
const whyOf = ({ suggest }: WithOptions, { id }: Option): string | undefined =>
  suggest && [suggest.answer].flat().includes(id)
    ? word("request.suggested", { why: suggest.why })
    : undefined;
const chosenIn = ({ answer }: Said): string[] => [answer ?? []].flat().map(String);

interface Group {
  readonly node: HTMLElement;
  show(chosen: readonly string[]): void;
}
interface GroupGiven {
  readonly ask: WithOptions;
  readonly choose: (option: Option) => void;
  readonly help: (option: Option, index: number) => string;
}

function asLever({ ask, choose, help }: GroupGiven): Group {
  const { node, show } = lever<string>({
    name: ask.question,
    options: ask.of.map((option, index) => ({
      value: option.id,
      words: option.words,
      help: help(option, index),
      ...(whyOf(ask, option) && { icon: "best" }),
    })),
    now: "",
    choose(id) {
      const option = ask.of.find((one) => one.id === id);
      if (option) {
        choose(option);
      }
    },
    look: "small",
  });
  return { node, show: ([chosen = ""]) => show(chosen) };
}

function asInputs({ ask, choose, help }: GroupGiven, look: Look): Group {
  const inputs = ask.of.map((option) =>
    make("input", {
      type: ask.kind === "one" ? "radio" : "checkbox",
      name: `request-${ask.id}`,
      class: "unseen",
      onchange: () => choose(option),
    }),
  );
  const focusWithoutRing = (index: number) => () =>
    inputs[index]?.focus({ preventScroll: true, focusVisible: false });
  const drawn = ask.of.map((option, index) => {
    const why = whyOf(ask, option);
    const face = { title: help(option, index), onpointerup: focusWithoutRing(index) };
    const star = why ? icon("best") : undefined;
    return look === "list"
      ? make(
          "label",
          { class: "option", ...face },
          inputs[index],
          make("kbd", {}, String(index + 1)),
          make(
            "span",
            { class: "option-says" },
            make("b", {}, option.words),
            option.line ? make("span", {}, option.line) : undefined,
            why ? make("span", { class: "suggested" }, star, why) : undefined,
          ),
        )
      : make(
          "label",
          { class: "cap small", ...face },
          inputs[index],
          star,
          make("span", { class: "cap-words" }, option.words),
        );
  });
  return {
    node: make(
      "div",
      {
        class: look === "list" ? "options" : "choices",
        role: ask.kind === "one" ? "radiogroup" : "group",
        "aria-label": ask.question,
      },
      ...drawn,
    ),
    show(chosen) {
      inputs.forEach((input, index) => {
        input.checked = chosen.includes(ask.of[index]?.id ?? "");
      });
    },
  };
}

interface Explained {
  readonly node: HTMLElement;
  show(onPage: Settings): void;
}
function explanationOf(ask: WithOptions): Explained {
  const shown = ask.of.map(() => make("small", { hidden: true }, word("request.onPage")));
  const node = make(
    "dl",
    { class: "about-options" },
    ...ask.of.flatMap((option, index) => {
      const why = whyOf(ask, option);
      return [
        make("dt", {}, option.words, shown[index]),
        make(
          "dd",
          {},
          option.line ?? "",
          why ? make("span", { class: "suggested" }, icon("best"), why) : undefined,
        ),
      ];
    }),
  );
  return {
    node,
    show(onPage) {
      ask.of.forEach(({ sets }, index) => {
        const isOnPage =
          sets !== undefined &&
          Object.entries(sets).every(([value, setting]) => onPage[value] === setting);
        shown[index]?.toggleAttribute("hidden", !isOnPage);
      });
    },
  };
}
function suggestionOf({ of, suggest }: WithOptions): HTMLElement {
  const ids = [suggest?.answer ?? []].flat();
  const answer = of
    .filter(({ id }) => ids.includes(id))
    .map(({ words }) => words)
    .join(", ");
  const words = word("request.suggestedAnswer", { answer, why: suggest?.why ?? "" });
  return make("p", { class: "suggested" }, icon("best"), words);
}

type Choose = (now: readonly string[], id: string) => Change | undefined;

function optionsView(ask: WithOptions, acts: AskActs, choose: Choose): AskView {
  const look = lookOf(ask);
  let chosen: readonly string[] = [];
  const take = ({ id }: Option): void => {
    const next = choose(chosen, id);
    group.show(chosen);
    if (next) {
      acts.say(next);
    }
  };
  const hasNumbers = look === "list" || ask.of.some(({ line, sets }) => line ?? sets);
  const group = (look === "lever" ? asLever : asInputs)(
    {
      ask,
      choose: take,
      help: (option, index) =>
        [
          hasNumbers ? `${option.words} (${index + 1})` : option.words,
          option.line,
          whyOf(ask, option),
        ]
          .filter(Boolean)
          .join("\n"),
    },
    look,
  );
  const hasLines = look !== "list" && ask.of.some(({ line }) => line);
  const explained = hasLines ? explanationOf(ask) : undefined;
  const isSuggestionOpen = look !== "list" && !hasLines && ask.suggest !== undefined;
  const own = ownWords({
    name: word("request.ownWords"),
    hint: word(hasLines ? "request.otherWords" : "request.ownWords"),
    write: (words) => acts.say({ words }),
    goOn: acts.goOn,
  });
  return {
    node: group.node,
    more: [
      ...(explained ? [explained.node] : []),
      ...(isSuggestionOpen ? [suggestionOf(ask)] : []),
      own.field,
    ],
    field: own.field,
    hint: word(ask.kind === "one" ? "request.chooseOne" : "request.chooseSome"),
    show(said, onPage) {
      chosen = chosenIn(said);
      group.show(chosen);
      explained?.show(onPage);
      own.show(said.words ?? "");
    },
    ...(hasNumbers && {
      pick(index) {
        const option = ask.of[index];
        if (option) {
          take(option);
        }
      },
    }),
  };
}

export const one: ViewOfKind<"one"> = (ask, acts) =>
  optionsView(ask, acts, (_chosen, id) => ({ answer: id }));

export const some: ViewOfKind<"some"> = (ask, acts) =>
  optionsView(ask, acts, (chosen, id) => {
    const others = chosen.filter((one) => one !== id);
    const [first, ...rest] = others.length < chosen.length ? others : [...chosen, id];
    if (rest.length >= (ask.most ?? ask.of.length)) {
      acts.tell(word("request.atMost", { count: ask.most ?? ask.of.length }));
      return undefined;
    }
    return { answer: first === undefined ? undefined : [first, ...rest] };
  });
