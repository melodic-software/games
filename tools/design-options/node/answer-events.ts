import { randomUUID } from "node:crypto";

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
import { askedOptions, everyOption, goneFrom, type Plan } from "../core/plan.ts";

interface Given {
  readonly plan: Plan;
  readonly file: string;
  readonly tell: (event: ToolEvent) => void;
  readonly pauseMilliseconds?: number;
}

interface Told {
  readonly question: string;
  readonly place: Place;
  readonly isGone: boolean;
}

const usualPauseMilliseconds = 6000;
const mostLetters = 160;

function quoted(words: string): string {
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

/** Tells what a person said, one line for each option. A choice is told at once, words when they rest. */
export function openEvents({
  plan,
  file,
  tell,
  pauseMilliseconds = usualPauseMilliseconds,
}: Given) {
  let told: DesignAnswer | undefined;
  let now: DesignAnswer | undefined;
  let timer: NodeJS.Timeout | undefined;

  const inRound = everyOption(plan).map(({ question, place }): Told => {
    return { question: question.question, place, isGone: false };
  });
  const everyPlace = (): readonly Told[] => [
    ...inRound,
    ...(now ? goneFrom(plan, now) : []).map(({ question, place }) => {
      return { question, place, isGone: true };
    }),
  ];
  const asked = askedOptions(plan).map(({ place }) => place);
  const at = (answer: DesignAnswer | undefined, place: Place): AnsweredOption | undefined =>
    answer && optionIn(answer, place);

  function dataNow(
    about: Pick<DesignRoundEvent, "question" | "option" | "verdict"> = {},
  ): DesignRoundEvent {
    return {
      round: plan.id,
      ...about,
      answered: asked.filter((place) => at(now, place)?.verdict).length,
      of: asked.length,
      isFinished: now?.isFinished ?? false,
      file,
    };
  }
  const eventOf = (
    what: "answered" | "finished" | "closed",
    text: string,
    data: DesignRoundEvent,
  ): ToolEvent => ({
    format: "tool-event",
    version: 1,
    id: randomUUID(),
    name: `design-round.${what}`,
    at: Date.now(),
    from: "open-design-round",
    text,
    data: { ...data },
  });
  const countIn = ({ answered, of }: DesignRoundEvent): string => `${answered} of ${of} answered`;

  function tellOption({ question, place, isGone }: Told): void {
    const [before, option] = [at(told, place), at(now, place)];
    if (option && said(option) !== (before ? said(before) : nothing)) {
      const round = dataNow({ ...place, verdict: option.verdict });
      const text = `${sentenceOf(option, before, isGone)} (${question} ${countIn(round)})`;
      tell(eventOf("answered", text, round));
    }
  }
  function tellChanges(): void {
    clearTimeout(timer);
    everyPlace().forEach(tellOption);
    const round = dataNow();
    if (now?.words.trim() && now.words !== told?.words) {
      tell(eventOf("answered", `About the whole round: ${quoted(now.words)}`, round));
    }
    if (now?.isFinished && !told?.isFinished) {
      const text = `${plan.title} is finished, ${countIn(round)}. All of it: ${file}`;
      tell(eventOf("finished", text, round));
    }
    told = now;
  }
  const hasNewChoice = (): boolean =>
    now?.isFinished !== told?.isFinished ||
    everyPlace().some(
      ({ place }) => (at(now, place)?.verdict ?? null) !== (at(told, place)?.verdict ?? null),
    );

  return {
    begin(answer: DesignAnswer): void {
      if (now) {
        tellChanges();
      }
      told = answer;
      now = answer;
    },
    hear(answer: DesignAnswer): void {
      now = answer;
      clearTimeout(timer);
      if (hasNewChoice()) {
        tellChanges();
      } else {
        timer = setTimeout(tellChanges, pauseMilliseconds);
      }
    },
    close(): ToolEvent {
      if (now) {
        tellChanges();
      }
      const round = dataNow();
      const state = round.isFinished ? "finished" : "not finished";
      return eventOf("closed", `${plan.title} is closed, ${state}, ${countIn(round)}.`, round);
    },
  };
}
