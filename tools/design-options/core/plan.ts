import { type AnsweredOption, type DesignAnswer, isSamePlace, type Place } from "./answer.ts";
import type { Game, Piece } from "./generated/design-round.ts";

export type { Piece };

/** One picture, film, sound or whole page as the page of the round gets it. */
export interface PlannedShow {
  readonly name: string;
  readonly kind: "picture" | "film" | "sound" | "page";
  /** As the answers name it. */
  readonly file: string;
  readonly address: string;
  /** In pixels: how wide the copies are that can be asked for with ?width=. */
  readonly widths: readonly number[];
  /** Width by height of what is shown. */
  readonly shape: number;
  /** The part of the file that is shown. */
  readonly piece: Piece;
  readonly moment?: string;
  readonly isLive: boolean;
  readonly hasSound: boolean;
}
export interface PlannedOption {
  readonly id: string;
  readonly name: string;
  readonly about: string;
  readonly aboutAt?: Readonly<Record<string, string>>;
  readonly doubt: string;
  readonly isToday: boolean;
  readonly canBePlayed: boolean;
  readonly variant: unknown;
  readonly shows: readonly PlannedShow[];
}
export interface PlannedQuestion {
  readonly id: string;
  readonly question: string;
  readonly asks: string;
  readonly moment: string;
  /** Stands above the running game in the place of the moment. */
  readonly whilePlaying?: string;
  readonly startsAt?: string;
  readonly closeUp?: Piece;
  readonly moments: readonly { readonly id: string; readonly name: string }[];
  readonly options: readonly PlannedOption[];
}
export interface PlannedGame {
  readonly name: string;
  readonly address: string;
  readonly keys: NonNullable<Game["keys"]>;
  readonly commands: NonNullable<Game["commands"]>;
}
export interface Plan {
  readonly id: string;
  readonly title: string;
  readonly by: string;
  readonly purpose?: string;
  readonly before: readonly string[];
  readonly more: readonly string[];
  readonly isPractice: boolean;
  readonly game?: PlannedGame;
  readonly questions: readonly PlannedQuestion[];
}

/** What the page gets when it opens. Only the newest opening may save. */
export interface Opening {
  readonly visit: number;
  /** Names what this page shows. With another one, the options or their letters are other ones. */
  readonly edition: string;
  readonly plan: Plan;
  readonly answer: DesignAnswer | null;
}
/** What the page sends after each change. */
export interface Sent extends Pick<Opening, "visit" | "edition"> {
  /** The states of the file that the page has seen or written, by the time of their last change. */
  readonly knows: readonly number[];
  readonly answer: DesignAnswer;
}
export const showsAddress = "/shows/";
/** Says whether a page is still one of the running round. */
export const hereAddress = "/here/";
export const inGameAddress = "/in-game.ts";
/** How it goes with the server of the game. */
export interface GameState {
  readonly isStarting: boolean;
  /** Why it does not run, in its own words. */
  readonly trouble?: string;
}

/** An option with its question, and the place that both have in the answer. */
export interface PlacedOption {
  readonly question: PlannedQuestion;
  readonly option: PlannedOption;
  readonly place: Place;
}
/** Every option, in the order in which they are asked. */
export const everyOption = ({ questions }: Pick<Plan, "questions">): readonly PlacedOption[] =>
  questions.flatMap((question) =>
    question.options.map((option) => ({
      question,
      option,
      place: { question: question.id, option: option.id },
    })),
  );
/** Those that Yes, Almost or No can be said to. */
export const askedOptions = (plan: Pick<Plan, "questions">): readonly PlacedOption[] =>
  everyOption(plan).filter(({ option }) => !option.isToday);

/** An option that stands in the answer, although the round no longer has it. */
export interface GoneOption {
  /** What was asked, in words. */
  readonly question: string;
  readonly place: Place;
  readonly own: AnsweredOption;
}
export function goneFrom(
  plan: Pick<Plan, "questions">,
  answer: DesignAnswer,
): readonly GoneOption[] {
  const every = everyOption(plan);
  return answer.questions
    .flatMap(({ id, question, options }) =>
      options.map((own) => ({ question, place: { question: id, option: own.id }, own })),
    )
    .filter(({ place }) => !every.some((one) => isSamePlace(one.place, place)));
}

export const todayIn = ({ options }: PlannedQuestion): PlannedOption | undefined =>
  options.find(({ isToday }) => isToday);
/** What is seen of an option at one moment. A show without a moment is seen at all of them. */
export const showsAt = ({ shows }: PlannedOption, moment: string | undefined): PlannedShow[] =>
  shows.filter((show) => show.moment === undefined || show.moment === moment);
const seenAt = (option: PlannedOption, moment: string | undefined): readonly PlannedShow[] => {
  const seen = showsAt(option, moment);
  return seen.length > 0 ? seen : option.shows;
};
/** The one that stands for the option in a small place: the first in the round file. */
export const faceOf = (option: PlannedOption, moment?: string): PlannedShow | undefined =>
  seenAt(option, moment)[0];
/** The one that is most like the running game. */
export function liveFaceOf(option: PlannedOption, moment?: string): PlannedShow | undefined {
  const seen = seenAt(option, moment);
  return seen.find(({ isLive }) => isLive) ?? seen[0];
}
/** What is said about an option, in the words for this moment when it has its own. */
export const wordsAt = ({ about, aboutAt }: PlannedOption, moment: string | undefined): string =>
  (moment === undefined ? undefined : aboutAt?.[moment]) ?? about;
export const isPage = ({ kind }: PlannedShow): boolean => kind === "page";
/** Whether an option changes with the moment at all. */
export const hasMoments = ({ shows }: PlannedOption): boolean =>
  shows.some(({ moment }) => moment !== undefined);
