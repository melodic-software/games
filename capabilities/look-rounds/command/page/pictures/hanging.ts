import {
  liveFaceOf,
  type PlannedOption,
  type PlannedQuestion,
  type PlannedShow,
  showsAt,
  todayIn,
} from "../round/plan.ts";
import { word } from "../words/own.ts";

export const mostSeen = 3;

/** What hangs at each place of the wall. Of two, the first can be swapped for how it is today. */
export type Hanging = readonly (readonly PlannedShow[])[];

/** "Today" could also mean the game that an option was built into, so it gets a name of its own. */
export const isToday = ({ name }: PlannedShow): boolean => name === word("option.today");

export function hangingOf(
  question: PlannedQuestion,
  option: PlannedOption,
  moment: string | undefined,
): Hanging {
  const seen = showsAt(option, moment).slice(0, mostSeen);
  const today = todayIn(question);
  const face = today && today !== option ? liveFaceOf(today, moment) : undefined;
  if (!face) {
    return seen.map((show) => [show]);
  }
  const now = { ...face, name: word("option.today") };
  const swapped = seen.find(({ isLive }) => isLive) ?? seen[0];
  const places = seen.map((show) =>
    show === swapped && now.kind === show.kind ? [show, now] : [show],
  );
  return places.length < mostSeen ? [...places, [now]] : places;
}
