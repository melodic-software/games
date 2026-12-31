import type { Ask, FeedbackRequest, Step } from "./generated/feedback-request.ts";
import { faultWithNames, type Mistake, placed } from "./mistake.ts";
import { whyEmpty } from "./number-range.ts";
import { type PageValue, type PageValues, type Setting, whyUnfit } from "./page-value.ts";
import { repeatsIn } from "./repeats.ts";
import { kindOf } from "./request-kinds.ts";

type Placed<Thing> = Thing & { readonly place: string };
type Settings = Readonly<Record<string, Setting>>;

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

function mistakesInAsk(ask: Placed<Ask>, offered: PageValues): Mistake[] {
  const options = "of" in ask ? ask.of : [];
  return [
    ...kindOf(ask)
      .mistakes(ask)
      .map((mistake) => ({ ...mistake, place: `${ask.place}.${mistake.place}` })),
    ...options.flatMap(({ sets }, index) =>
      mistakesInSettings(`${ask.place}.of[${index}].sets`, offered, sets),
    ),
  ];
}

const asksOf = ({ asks, place }: Placed<Step>): Placed<Ask>[] =>
  (asks ?? []).map((ask, index) => ({ ...ask, place: `${place}.asks[${index}]` }));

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
    ...asksOf(step).flatMap((ask) => mistakesInAsk(ask, offered)),
  ];
}

export function mistakesIn(
  { values = {}, steps }: FeedbackRequest,
  handedOver: PageValues = {},
): Mistake[] {
  const offered = { ...handedOver, ...values };
  const placedSteps = steps.map((step, index) => ({ ...step, place: `steps[${index}]` }));
  return [
    ...Object.entries(values).flatMap(([id, value]) => mistakesInValue(`values.${id}`, value)),
    ...repeatedIds("step", placedSteps),
    ...repeatedIds("question", placedSteps.flatMap(asksOf)),
    ...placedSteps.flatMap((step) => mistakesInStep(step, offered)),
  ];
}
