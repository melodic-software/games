import { lever, make } from "@melodic-software/design-system";

import { pageAt } from "#core/address.ts";
import type { Answers, Change, Missing, Settings } from "#core/answering.ts";
import { saidTo } from "#core/answering.ts";
import type { Ask, FeedbackRequest, Step } from "#core/generated/feedback-request.ts";
import type { Setting } from "#core/page-value.ts";

import type { Desk } from "../../slice.ts";
import { word } from "../../strings.ts";
import { viewOf } from "./kinds.ts";
import { tunesOf } from "./tunes.ts";

export interface StepActs {
  say(ask: string, change: Change): void;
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
  fieldOf(ask: string): HTMLElement | undefined;
  hintFor(missing: Missing): string;
}

function compareLever(compare: StepActs["compare"]) {
  return lever<"before" | "now">({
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
function linkTo(page: string | undefined): HTMLElement[] {
  const address = page === undefined ? undefined : new URL(page, location.href).href;
  if (address === undefined || pageAt(address) === pageAt(location.href)) {
    return [];
  }
  const face = { class: "cap small", href: address, title: word("request.openPageHelp") };
  return [make("a", face, word("request.openPage"))];
}
const paragraphs = (...all: readonly (string | false | undefined)[]): HTMLElement[] =>
  all.flatMap((words) => (words ? [make("p", { class: "lines" }, words)] : []));

function headOf(
  { title: onRequest }: FeedbackRequest,
  { title, words }: Step,
  asks: readonly Ask[],
) {
  const [only, ...others] = asks;
  const question = others.length === 0 ? only?.question : undefined;
  const head = title ?? question ?? words ?? onRequest;
  const about = title === undefined ? only && others.length === 0 && only.about : words;
  return { title: head, about: about || "" };
}

export function stepView({ screen, request, step, isFirst, acts }: Given): StepView {
  const asks: readonly Ask[] = step.asks ?? [];
  const { title, about } = headOf(request, step, asks);
  const views = asks.map((ask) => {
    const view = viewOf(ask, { ...acts, say: (change) => acts.say(ask.id, change) });
    const name = ask.question === title ? undefined : make("h3", {}, ask.question);
    const node = make("div", { class: `ask ask-${ask.kind}` }, name, view.node);
    return { ask, view, node };
  });
  const tunes = tunesOf({ screen, values: request.values ?? {}, step, tune: acts.tune });
  const compare = step.before && compareLever(acts.compare);
  compare?.node.classList.add("compare");
  const isElsewhere = (words: string | undefined): string | undefined =>
    words === title || words === about ? undefined : words;
  return {
    title,
    about,
    small: [
      ...(compare ? [compare.node] : []),
      ...views.map(({ node }) => node),
      ...tunes.nodes,
      ...linkTo(step.page),
    ],
    more: [
      ...(isFirst && request.purpose
        ? [make("p", { class: "lines request-purpose" }, request.purpose)]
        : []),
      ...paragraphs(isElsewhere(step.words), ...asks.map((ask) => isElsewhere(ask.about))),
      ...views.flatMap(({ view }) => view.more),
    ],
    compares: compare !== undefined,
    show(answers, onPage, isBefore) {
      compare?.show(isBefore ? "before" : "now");
      for (const { ask, view } of views) {
        view.show(saidTo(answers, ask.id), onPage);
      }
      tunes.show(answers, onPage);
    },
    pick(index) {
      const pick = views.find(({ view }) => view.pick)?.view.pick;
      pick?.(index);
      return pick !== undefined;
    },
    fieldOf: (wanted) => views.find(({ ask }) => ask.id === wanted)?.view.field,
    hintFor(missing) {
      switch (missing.is) {
        case "words":
          return word("request.needsWords", { option: missing.option });
        case "mark":
          return word("request.needsMark", { option: missing.option });
        case "options":
          return word("request.atLeast", { count: missing.least });
        default:
          return views[0]?.view.hint ?? tunes.hint;
      }
    },
  };
}
