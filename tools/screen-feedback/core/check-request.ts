import type { FeedbackRequest, Question, Step } from "./generated/feedback-request.ts";
import { faultWithNames, type Mistake, placed } from "./mistake.ts";
import { whyEmpty } from "./number-range.ts";
import { type PageValue, type PageValues, type Setting, whyUnfit } from "./page-value.ts";
import { repeatsIn } from "./repeats.ts";
import { kindOf } from "./request-kinds.ts";

type Placed<Thing> = Thing & { readonly place: string };
type Settings = Readonly<Record<string, Setting>>;
export interface Offered {
  readonly tools: readonly string[];
  readonly values?: PageValues;
}

const mistakesInValue = (place: string, value: PageValue & { start: Setting }): Mistake[] => [
  ...placed(`${place}.min`, whyEmpty(value)),
  ...placed(`${place}.start`, whyUnfit(value, value.start)),
];

const repeatedIds = (what: string, things: readonly Placed<{ readonly id: string }>[]) =>
  repeatsIn(things.map(({ id }) => id)).map(({ id, index }) => ({
    place: `${things[index]?.place}.id`,
    reason: `Another ${what} has the id "${id}".`,
  }));

const unknownValue = (name: string, offered: PageValues) =>
  faultWithNames(`There is no value "${name}".`, Object.keys(offered));
const valueCalled = (name: string, offered: PageValues): PageValue | undefined =>
  Object.hasOwn(offered, name) ? offered[name] : undefined;

const mistakesInSettings = (
  place: string,
  offered: PageValues,
  settings: Settings = {},
): Mistake[] =>
  Object.entries(settings).flatMap(([name, setting]) => {
    const value = valueCalled(name, offered);
    return placed(
      `${place}.${name}`,
      value ? whyUnfit(value, setting) : unknownValue(name, offered),
    );
  });

function mistakesInQuestion(question: Placed<Question>, offered: PageValues): Mistake[] {
  const options = "options" in question ? question.options : [];
  return [
    ...kindOf(question)
      .mistakes(question)
      .map((mistake) => ({ ...mistake, place: `${question.place}.${mistake.place}` })),
    ...options.flatMap(({ sets }, index) =>
      mistakesInSettings(`${question.place}.options[${index}].sets`, offered, sets),
    ),
  ];
}

const questionsOf = ({ questions, place }: Placed<Step>): Placed<Question>[] =>
  (questions ?? []).map((question, index) => ({
    ...question,
    place: `${place}.questions[${index}]`,
  }));

function mistakesInStep(step: Placed<Step>, offered: PageValues): Mistake[] {
  const { place, sets, before, tunes } = step;
  return [
    ...mistakesInSettings(`${place}.sets`, offered, sets),
    ...mistakesInSettings(`${place}.before`, offered, before),
    ...(tunes ?? []).flatMap((name, index) =>
      placed(
        `${place}.tunes[${index}]`,
        valueCalled(name, offered) ? undefined : unknownValue(name, offered),
      ),
    ),
    ...questionsOf(step).flatMap((question) => mistakesInQuestion(question, offered)),
  ];
}

const mistakesInTools = (names: readonly string[], offered: readonly string[]): Mistake[] =>
  names.flatMap((name, index) =>
    placed(
      `tools[${index}]`,
      offered.includes(name) || name !== ""
        ? undefined
        : faultWithNames(`There is no tool "${name}".`, offered),
    ),
  );

export function mistakesIn(
  { tools, values = {}, steps }: FeedbackRequest,
  known: Offered,
): Mistake[] {
  const offered = { ...known.values, ...values };
  const placedSteps = steps.map((step, index) => ({ ...step, place: `steps[${index}]` }));
  return [
    ...mistakesInTools(tools ?? [], known.tools),
    ...Object.entries(values).flatMap(([id, value]) => mistakesInValue(`values.${id}`, value)),
    ...repeatedIds("step", placedSteps),
    ...repeatedIds("question", placedSteps.flatMap(questionsOf)),
    ...placedSteps.flatMap((step) => mistakesInStep(step, offered)),
  ];
}
