import { word } from "../browser/strings.ts";
import {
  type AnsweredOption,
  type DesignAnswer,
  isSaid,
  optionIn,
  type Place,
} from "../core/answer.ts";
import type { DesignRoundEvent } from "../core/generated/design-round-event.ts";
import type { ToolEvent } from "../core/generated/tool-event.ts";
import { askedOptions, everyOption, goneFrom } from "../core/plan.ts";
import { countIn, type EventsGiven, openEventFrame, roundEvent } from "./event-frame.ts";

interface Told {
  readonly question: string;
  readonly place: Place;
  readonly isGone: boolean;
}

const mostLetters = 160;

export function quoted(words: string): string {
  const line = words.trim().replaceAll(/\s+/g, " ");
  return `“${line.length > mostLetters ? `${line.slice(0, mostLetters).trimEnd()} …` : line}”`;
}

function openingOf({ name, verdict }: AnsweredOption, isGone: boolean): string {
  const told = isGone ? `${name}, a removed option` : name;
  if (verdict) {
    return `${told}: ${word(`verdict.${verdict}`)}.`;
  }
  return isGone ? `${told}.` : `${told}, no answer yet.`;
}
function sentenceOf(
  option: AnsweredOption,
  before: AnsweredOption | undefined,
  isGone: boolean,
): string {
  const { words, keep, spots } = option;
  const told = [openingOf(option, isGone)];
  if (words.trim() && words !== before?.words) {
    told.push(quoted(words));
  }
  if (keep.trim() && keep !== before?.keep) {
    told.push(`Keep: ${quoted(keep)}`);
  }
  for (const spot of spots.filter(isSaid)) {
    const old = before?.spots.find(({ id }) => id === spot.id);
    if (spot.words !== old?.words || spot.means !== old?.means) {
      const says = spot.words.trim() ? ` ${quoted(spot.words)}` : "";
      told.push(`Spot in ${quoted(spot.shows)}${spot.means ? `, ${spot.means}` : ""}:${says}`);
    }
  }
  return told.join(" ");
}

const said = ({ verdict, words, keep, spots }: AnsweredOption): string =>
  JSON.stringify([verdict, words.trim(), keep.trim(), spots.filter(isSaid)]);
const nothing = JSON.stringify([null, "", "", []]);

/** Tells what a person said, one line for each option. */
export function openEvents({ file, ...given }: EventsGiven) {
  const { plan } = given;
  const inRound = everyOption(plan).map(({ question, place }): Told => {
    return { question: question.question, place, isGone: false };
  });
  const everyPlace = (now: DesignAnswer): readonly Told[] => [
    ...inRound,
    ...goneFrom(plan, now).map(({ question, place }) => ({ question, place, isGone: true })),
  ];
  const asked = askedOptions(plan).map(({ place }) => place);
  const at = (answer: DesignAnswer | undefined, place: Place): AnsweredOption | undefined =>
    answer && optionIn(answer, place);

  const dataOf = (
    answer: DesignAnswer | undefined,
    about: Pick<DesignRoundEvent, "question" | "option" | "verdict"> = {},
  ): DesignRoundEvent => ({
    round: plan.id,
    ...about,
    answered: asked.filter((place) => at(answer, place)?.verdict).length,
    of: asked.length,
    isFinished: answer?.isFinished ?? false,
    file,
  });

  return openEventFrame({
    ...given,
    dataOf,
    eventsFor({ now, told }) {
      const aboutOption = ({ question, place, isGone }: Told): ToolEvent[] => {
        const [before, option] = [at(told, place), at(now, place)];
        if (!option || said(option) === (before ? said(before) : nothing)) {
          return [];
        }
        const round = dataOf(now, { ...place, verdict: option.verdict });
        const text = `${sentenceOf(option, before, isGone)} (${question} ${countIn(round)})`;
        return [roundEvent("answered", text, round)];
      };
      const round = dataOf(now);
      const events = everyPlace(now).flatMap(aboutOption);
      if (now.words.trim() && now.words !== told?.words) {
        events.push(roundEvent("answered", `About the whole round: ${quoted(now.words)}`, round));
      }
      if (now.isFinished && !told?.isFinished) {
        const text = `${plan.title} is finished, ${countIn(round)}. All of it: ${file}`;
        events.push(roundEvent("finished", text, round));
      }
      return events;
    },
    isToldAtOnce: ({ now, told }) =>
      now.isFinished !== told?.isFinished ||
      everyPlace(now).some(
        ({ place }) => (at(now, place)?.verdict ?? null) !== (at(told, place)?.verdict ?? null),
      ),
  });
}
