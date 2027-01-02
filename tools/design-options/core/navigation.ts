import { type DesignAnswer, isSamePlace, optionIn, type Place } from "./answer.ts";
import { askedOptions, everyOption, type PlacedOption, type Plan } from "./plan.ts";

/** What comes next. "words" asks for the answer to the option that is seen, because nothing else is open. */
export type Step =
  | { readonly to: "option"; readonly place: Place }
  | { readonly to: "question"; readonly question: string }
  | { readonly to: "words" }
  | { readonly to: "result" };
/** The pages from which a person goes on through the round. */
export type StepFrom = "start" | "beside" | "answering";

export const hasVerdict = (answer: DesignAnswer, place: Place): boolean =>
  Boolean(optionIn(answer, place)?.verdict);

/** How much of these questions has an answer. */
export function progressIn(questions: Plan["questions"], answer: DesignAnswer) {
  const asked = askedOptions({ questions });
  const done = asked.filter(({ place }) => hasVerdict(answer, place));
  return { done: done.length, of: asked.length };
}

/** Every place of a round, and the way from one to another. */
export function openPlaces(plan: Plan, isAnswered: (place: Place) => boolean) {
  const every = everyOption(plan);
  const [first] = every as readonly [PlacedOption];

  const at = (place: Place): PlacedOption =>
    every.find((one) => isSamePlace(one.place, place)) ?? first;
  const isOpen = (place: Place): boolean => !at(place).option.isToday && !isAnswered(place);

  function openAfter(place: Place): Place[] {
    const from = every.indexOf(at(place));
    const later = [...every.slice(from + 1), ...every.slice(0, from)].map((one) => one.place);
    return later.filter(isOpen);
  }
  function nextOpen(place: Place): Place | undefined {
    const open = openAfter(place);
    return open.find(({ question }) => question === place.question) ?? open[0];
  }
  function after(place: Place): Step {
    const next = nextOpen(place);
    if (!next) {
      return isOpen(place) ? { to: "words" } : { to: "result" };
    }
    return next.question === place.question
      ? { to: "option", place: next }
      : { to: "question", question: next.question };
  }
  function afterStart(place: Place): Step {
    const next = isOpen(place) ? place : nextOpen(place);
    if (!next) {
      return { to: "result" };
    }
    return plan.questions.length > 1
      ? { to: "question", question: next.question }
      : { to: "option", place: next };
  }
  const beside = <One>(all: readonly One[], one: One, by: number): One =>
    all[(all.indexOf(one) + by + all.length) % all.length] ?? one;

  return {
    at,
    get begin(): Place {
      return (every.find(({ place }) => isOpen(place)) ?? first).place;
    },
    firstOf(question: string): Place {
      const own = every.filter(({ place }) => place.question === question);
      return (own.find(({ place }) => isOpen(place)) ?? own[0] ?? first).place;
    },
    stepFrom(page: StepFrom, place: Place): Step {
      if (page === "start") {
        return afterStart(place);
      }
      return page === "beside" && isOpen(place) ? { to: "option", place } : after(place);
    },
    optionBeside(place: Place, by: number): Place {
      const { question, option } = at(place);
      return { ...place, option: beside(question.options, option, by).id };
    },
    openQuestionAfter: (place: Place): string | undefined =>
      openAfter(place).find(({ question }) => question !== place.question)?.question,
    questionBeside: (place: Place, by: number): string =>
      beside(plan.questions, at(place).question, by).id,
  };
}
