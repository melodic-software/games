import { make, radioGroup } from "@melodic-software/design-system";

import type { Answers, Change, Missing, Settings } from "#core/answering.ts";
import { saidTo } from "#core/answering.ts";
import type { FeedbackRequest, Question, Step } from "#core/generated/feedback-request.ts";
import type { Setting } from "#core/page-value.ts";

import type { Desk } from "../../slice.ts";
import { word } from "../../strings.ts";
import { isHere } from "../../surface/describe.ts";
import { viewOf } from "./kinds.ts";
import { tunesOf } from "./tunes.ts";

export interface StepActs {
  say(question: string, change: Change): void;
  tune(value: string, change: readonly [Setting, Setting]): void;
  tell(words: string): void;
  goOn(): void;
  point(): void;
  compare(isBefore: boolean): void;
}
interface Given {
  readonly screen: Desk["screen"];
  readonly request: FeedbackRequest;
  readonly step: Step;
  readonly isFirst: boolean;
  readonly acts: StepActs;
}
export interface StepView {
  readonly title: string;
  readonly about: string;
  readonly small: readonly HTMLElement[];
  readonly more: readonly HTMLElement[];
  readonly compares: boolean;
  show(answers: Answers, onPage: Settings, isBefore: boolean): void;
  pick(index: number): boolean;
  asksForWords(): boolean;
  fieldFor(missing: Missing): HTMLElement | undefined;
  hintFor(missing: Missing): string;
}

function compareRadioGroup(compare: StepActs["compare"]) {
  return radioGroup<"before" | "now">({
    name: word("request.compare"),
    options: [
      { value: "before", words: word("request.before"), help: word("request.beforeHelp") },
      { value: "now", words: word("request.now"), help: word("request.nowHelp") },
    ],
    now: "now",
    choose: (shown) => compare(shown === "before"),
    look: "small",
  });
}
function linkTo(page: string | undefined): HTMLAnchorElement | undefined {
  if (page === undefined) {
    return undefined;
  }
  const href = new URL(page, location.href).href;
  const face = { class: "button small", href, title: word("request.openPageHelp") };
  return make("a", face, make("span", {}, word("request.openPage")));
}
const paragraphs = (...all: readonly (string | false | undefined)[]): HTMLElement[] =>
  all.flatMap((words) => (words ? [make("p", { class: "lines" }, words)] : []));

function headOf(
  { title: onRequest }: FeedbackRequest,
  { title, text }: Step,
  questions: readonly Question[],
) {
  const [only, ...others] = questions;
  const question = others.length === 0 ? only?.question : undefined;
  const head = title ?? question ?? text ?? onRequest;
  const about = title === undefined ? only && others.length === 0 && only.description : text;
  return { title: head, about: about || "" };
}

export function stepView({ screen, request, step, isFirst, acts }: Given): StepView {
  const questions: readonly Question[] = step.questions ?? [];
  const { title, about } = headOf(request, step, questions);
  const views = questions.map((question) => {
    const view = viewOf(question, { ...acts, say: (change) => acts.say(question.id, change) });
    const name = question.question === title ? undefined : make("h3", {}, question.question);
    const node = make("div", { class: `question question-${question.kind}` }, name, view.node);
    return { question, view, node };
  });
  const tunes = tunesOf({ screen, values: request.values ?? {}, step, tune: acts.tune });
  const compare = step.before && compareRadioGroup(acts.compare);
  compare?.node.classList.add("compare");
  const link = linkTo(step.page);
  const isElsewhere = (words: string | undefined): string | undefined =>
    words === title || words === about ? undefined : words;
  return {
    title,
    about,
    small: [
      ...(compare ? [compare.node] : []),
      ...views.map(({ node }) => node),
      ...tunes.nodes,
      ...(link ? [link] : []),
    ],
    more: [
      ...(isFirst && request.purpose
        ? [make("p", { class: "lines request-purpose" }, request.purpose)]
        : []),
      ...paragraphs(
        isElsewhere(step.text),
        ...questions.map((question) => isElsewhere(question.description)),
      ),
      ...views.flatMap(({ view }) => view.more),
    ],
    compares: compare !== undefined,
    show(answers, onPage, isBefore) {
      compare?.show(isBefore ? "before" : "now");
      for (const { question, view } of views) {
        view.show(saidTo(answers, question.id), onPage);
      }
      tunes.show(answers, onPage);
      if (link) {
        link.hidden = isHere(link.href);
      }
    },
    pick(index) {
      const pick = views.find(({ view }) => view.pick)?.view.pick;
      pick?.(index);
      return pick !== undefined;
    },
    asksForWords: () => views.some(({ view }) => view.asksForWords?.()),
    fieldFor(missing) {
      if (missing.is === "text") {
        return views.find(({ question }) => question.id === missing.question)?.view.field;
      }
      const [first] = views;
      const isTextFirst = missing.is === "everything" && first?.question.kind === "text";
      return isTextFirst ? first.view.field : undefined;
    },
    hintFor(missing) {
      switch (missing.is) {
        case "text":
          return word("request.needsText", { option: missing.option });
        case "mark":
          return word("request.needsMark", { option: missing.option });
        case "options":
          return word("request.atLeast", { count: missing.minItems });
        default:
          return views[0]?.view.hint ?? tunes.hint;
      }
    },
  };
}
