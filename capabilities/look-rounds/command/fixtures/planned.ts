import type { Plan, PlannedOption, PlannedQuestion, PlannedShow } from "../page/round/plan.ts";

/** Parts of a plan, as the page gets them, with nothing in them but what a test asks for. */
export const plannedShow = (name: string, more: Partial<PlannedShow> = {}): PlannedShow => ({
  name,
  kind: "picture",
  file: `${name}.png`,
  address: `/shows/${name}`,
  widths: [160, 320, 1600],
  shape: 16 / 9,
  piece: { left: 0, top: 0, width: 1, height: 1 },
  isLive: false,
  hasSound: false,
  ...more,
});
export const plannedOption = (id: string, more: Partial<PlannedOption> = {}): PlannedOption => ({
  id,
  name: id,
  about: "",
  doubt: "",
  isToday: false,
  canBePlayed: false,
  variant: null,
  shows: [plannedShow(`drawn-${id}`)],
  ...more,
});
export const plannedQuestion = (
  options: readonly PlannedOption[],
  id = "water",
): PlannedQuestion => ({
  id,
  question: "What does the water look like?",
  asks: "This?",
  moment: "",
  moments: [],
  options,
});
export const planWith = (...questions: readonly PlannedQuestion[]): Plan => ({
  id: "frog-1",
  title: "Frog Hop, round 1",
  by: "owner",
  before: [],
  more: [],
  isPractice: false,
  questions,
});
