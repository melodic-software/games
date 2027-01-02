import { icon, make, radioGroup } from "@melodic-software/design-system";

import type { Change, Said, Settings } from "#core/answering.ts";
import type { QuestionByKind } from "#core/request-kinds/kind.ts";

import { word } from "../../strings.ts";
import { leadToWords, ownWords } from "./own-words.ts";
import type { QuestionActs, QuestionView, ViewOfKind } from "./question-view.ts";

type WithOptions = QuestionByKind["single-select" | "multi-select"];
type Option = WithOptions["options"][number];
type Look = "radio-group" | "buttons" | "list";

const mostSideBySide = 4;
const lettersSideBySide = 36;

const lookOf = ({ kind, options }: WithOptions): Look => {
  const letters = options.map(({ label }) => label).join("").length;
  if (options.length > mostSideBySide || letters > lettersSideBySide) {
    return "list";
  }
  return kind === "single-select" && options.some(({ sets }) => sets) ? "radio-group" : "buttons";
};
const whyOf = ({ suggestion }: WithOptions, { id }: Option): string | undefined =>
  suggestion && [suggestion.answer].flat().includes(id)
    ? word("request.suggested", { why: suggestion.why })
    : undefined;
const chosenIn = ({ answer }: Said): string[] => [answer ?? []].flat().map(String);

interface Group {
  readonly node: HTMLElement;
  show(chosen: readonly string[]): void;
}
interface GroupGiven {
  readonly question: WithOptions;
  readonly choose: (option: Option) => void;
  readonly help: (option: Option, index: number) => string;
}

function asRadioGroup({ question, choose, help }: GroupGiven): Group {
  const { node, show } = radioGroup<string>({
    name: question.question,
    options: question.options.map((option, index) => ({
      value: option.id,
      words: option.label,
      help: help(option, index),
      ...(whyOf(question, option) && { icon: "best" }),
    })),
    now: "",
    choose(id) {
      const option = question.options.find((one) => one.id === id);
      if (option) {
        choose(option);
      }
    },
    look: "small",
  });
  return { node, show: ([chosen = ""]) => show(chosen) };
}

function asInputs({ question, choose, help }: GroupGiven, look: Look): Group {
  const inputs = question.options.map((option) =>
    make("input", {
      type: question.kind === "single-select" ? "radio" : "checkbox",
      name: `request-${question.id}`,
      class: "unseen",
      onchange: () => choose(option),
    }),
  );
  const focusWithoutRing = (index: number) => () =>
    inputs[index]?.focus({ preventScroll: true, focusVisible: false });
  const drawn = question.options.map((option, index) => {
    const why = whyOf(question, option);
    const face = { title: help(option, index), onpointerup: focusWithoutRing(index) };
    const star = why ? icon("best") : undefined;
    return look === "list"
      ? make(
          "label",
          { class: "option takes-ring", ...face },
          inputs[index],
          make("kbd", {}, String(index + 1)),
          make(
            "span",
            { class: "option-says" },
            make("b", {}, option.label),
            option.description ? make("span", {}, option.description) : undefined,
            why ? make("span", { class: "suggested" }, star, why) : undefined,
          ),
        )
      : make(
          "label",
          { class: "button small takes-ring", ...face },
          inputs[index],
          star,
          make("span", { class: "button-words" }, option.label),
        );
  });
  return {
    node: make(
      "div",
      {
        class: look === "list" ? "options" : "choices",
        role: question.kind === "single-select" ? "radiogroup" : "group",
        "aria-label": question.question,
      },
      ...drawn,
    ),
    show(chosen) {
      inputs.forEach((input, index) => {
        input.checked = chosen.includes(question.options[index]?.id ?? "");
      });
    },
  };
}

interface Explained {
  readonly node: HTMLElement;
  show(onPage: Settings): void;
}
function explanationOf(question: WithOptions): Explained {
  const shown = question.options.map(() => make("small", { hidden: true }, word("request.onPage")));
  const node = make(
    "dl",
    { class: "about-options" },
    ...question.options.flatMap((option, index) => {
      const why = whyOf(question, option);
      return [
        make("dt", {}, option.label, shown[index]),
        make(
          "dd",
          {},
          option.description ?? "",
          why ? make("span", { class: "suggested" }, icon("best"), why) : undefined,
        ),
      ];
    }),
  );
  return {
    node,
    show(onPage) {
      question.options.forEach(({ sets }, index) => {
        const isOnPage =
          sets !== undefined &&
          Object.entries(sets).every(([value, setting]) => onPage[value] === setting);
        shown[index]?.toggleAttribute("hidden", !isOnPage);
      });
    },
  };
}
function suggestionOf({ options, suggestion }: WithOptions): HTMLElement {
  const ids = [suggestion?.answer ?? []].flat();
  const answer = options
    .filter(({ id }) => ids.includes(id))
    .map(({ label }) => label)
    .join(", ");
  const words = word("request.suggestedAnswer", { answer, why: suggestion?.why ?? "" });
  return make("p", { class: "suggested" }, icon("best"), words);
}

type Choose = (now: readonly string[], id: string) => Change | undefined;

function optionsView(question: WithOptions, acts: QuestionActs, choose: Choose): QuestionView {
  const look = lookOf(question);
  let chosen: readonly string[] = [];
  let hasWords = false;
  const asksForWords = (): boolean =>
    question.options.some(({ id, needs }) => needs === "text" && chosen.includes(id));
  const take = ({ id, needs }: Option): void => {
    const next = choose(chosen, id);
    group.show(chosen);
    if (!next) {
      return;
    }
    acts.say(next);
    if (needs === "text" && chosen.includes(id)) {
      toWords.chosen();
    }
  };
  const hasNumbers =
    look === "list" || question.options.some(({ description, sets }) => description ?? sets);
  const group = (look === "radio-group" ? asRadioGroup : asInputs)(
    {
      question,
      choose: take,
      help: (option, index) =>
        [
          hasNumbers ? `${option.label} (${index + 1})` : option.label,
          option.description,
          whyOf(question, option),
        ]
          .filter(Boolean)
          .join("\n"),
    },
    look,
  );
  const hasDescriptions =
    look !== "list" && question.options.some(({ description }) => description);
  const explained = hasDescriptions ? explanationOf(question) : undefined;
  const isSuggestionOpen = look !== "list" && !hasDescriptions && question.suggestion !== undefined;
  const own = ownWords({
    name: word("request.ownWords"),
    hint: word(hasDescriptions ? "request.otherWords" : "request.ownWords"),
    write: (words) => acts.say({ text: words }),
    goOn: acts.goOn,
  });
  const toWords = leadToWords(group.node, own.field, () => asksForWords() && !hasWords);
  return {
    node: group.node,
    more: [
      ...(explained ? [explained.node] : []),
      ...(isSuggestionOpen ? [suggestionOf(question)] : []),
      own.field,
    ],
    field: own.field,
    asksForWords,
    hint: word(question.kind === "single-select" ? "request.chooseOne" : "request.chooseSome"),
    show(said, onPage) {
      chosen = chosenIn(said);
      hasWords = Boolean(said.text?.trim() || said.comments?.length);
      own.field.toggleAttribute("data-asked", asksForWords());
      group.show(chosen);
      explained?.show(onPage);
      own.show(said.text ?? "");
    },
    ...(hasNumbers && {
      pick(index) {
        const option = question.options[index];
        if (option) {
          take(option);
        }
      },
    }),
  };
}

export const singleSelect: ViewOfKind<"single-select"> = (question, acts) =>
  optionsView(question, acts, (_chosen, id) => ({ answer: id }));

export const multiSelect: ViewOfKind<"multi-select"> = (question, acts) =>
  optionsView(question, acts, (chosen, id) => {
    const others = chosen.filter((one) => one !== id);
    const [first, ...rest] = others.length < chosen.length ? others : [...chosen, id];
    if (rest.length >= (question.maxItems ?? question.options.length)) {
      acts.tell(word("request.atMost", { count: question.maxItems ?? question.options.length }));
      return undefined;
    }
    return { answer: first === undefined ? undefined : [first, ...rest] };
  });
