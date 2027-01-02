import type { HelpRow, KeyAction } from "@melodic-software/design-system";

import { type Verdict, verdicts } from "../core/answer.ts";
import { markOf, pageKey } from "../core/marks.ts";
import { hasMoments, isPage, type Plan, todayIn } from "../core/plan.ts";
import { word } from "./strings.ts";

interface Does {
  readonly showNumber: (number: number) => void;
  readonly step: (by: number) => void;
  readonly stepQuestion: (by: number) => void;
  readonly goOn: () => void;
  readonly choose: (verdict: Verdict) => void;
  readonly write: () => void;
  readonly keep: () => void;
  readonly undo: () => void;
  readonly play: () => void;
  readonly changeMoment: () => void;
  readonly holdToday: (isHeld: boolean) => void;
  readonly toggleCloser: () => void;
  readonly enlarge: () => void;
  readonly showBeside: () => void;
  readonly showStart: () => void;
  readonly showResult: () => void;
  readonly goBack: () => void;
  readonly help: () => void;
}
/** What is on the screen now, as far as keys must know it. */
export interface Now {
  readonly isAnswering: boolean;
  readonly isPlaying: boolean;
  readonly isFinished: boolean;
  readonly canUndo: boolean;
  readonly canPlay: boolean;
  readonly canGoBack: boolean;
  readonly hasMoments: boolean;
  readonly hasToday: boolean;
  readonly hasPictures: boolean;
  readonly hasPages: boolean;
}
type Row = Omit<KeyAction, "group"> & { readonly isOfUse?: boolean };

export const letter = (key: string) => ({ keys: [key.toLowerCase()], shown: key });
export const inGroup = (group: string, rows: readonly Row[]): KeyAction[] =>
  rows.filter(({ isOfUse = true }) => isOfUse).map((row) => ({ group, ...row }));

/** Every key of the page. What this round has no use for is left out, so no key in the list is dead. */
export function keyTable(plan: Plan, does: Does, now: () => Now): KeyAction[] {
  const isOnPictures = (): boolean => !(now().isPlaying || now().isFinished);
  const isAnswering = (): boolean => now().isAnswering;
  return [
    ...inGroup(word("keys.goTo"), waysToGo(plan, does, { isOnPictures, isAnswering, now })),
    ...inGroup(word("answer.yours"), waysToAnswer(does, now)),
    ...inGroup(word("keys.pictures"), waysToLook(plan, does, { isOnPictures, isAnswering, now })),
  ];
}

interface When {
  readonly isOnPictures: () => boolean;
  readonly isAnswering: () => boolean;
  readonly now: () => Now;
}

function waysToGo(plan: Plan, does: Does, { isOnPictures, isAnswering, now }: When): Row[] {
  const most = Math.max(...plan.questions.map(({ options }) => options.length));
  const hasMany = plan.questions.length > 1;
  return [
    {
      keys: Array.from({ length: most }, (_, index) => String(index + 1)),
      shown: most > 1 ? `1–${most}` : "1",
      does: word(plan.game ? "keys.optionPlayed" : "keys.option"),
      isReady: () => !now().isFinished,
      press: ({ key }) => does.showNumber(Number(key)),
    },
    {
      keys: ["ArrowRight"],
      shown: "→",
      does: word("keys.nextOption"),
      isReady: isAnswering,
      press: () => does.step(1),
    },
    {
      keys: ["ArrowLeft"],
      shown: "←",
      does: word("keys.lastOption"),
      isReady: isAnswering,
      press: () => does.step(-1),
    },
    {
      keys: ["Enter"],
      shown: word("key.enter"),
      does: word("keys.goOn"),
      isReady: isOnPictures,
      press: does.goOn,
    },
    {
      ...letter(pageKey.beside),
      does: word("keys.beside"),
      isReady: isOnPictures,
      press: does.showBeside,
    },
    {
      keys: ["PageDown"],
      shown: word("key.pageDown"),
      does: word("keys.nextQuestion"),
      isOfUse: hasMany,
      isReady: isOnPictures,
      press: () => does.stepQuestion(1),
    },
    {
      keys: ["PageUp"],
      shown: word("key.pageUp"),
      does: word("keys.lastQuestion"),
      isOfUse: hasMany,
      isReady: isOnPictures,
      press: () => does.stepQuestion(-1),
    },
    {
      ...letter(pageKey.start),
      does: word("keys.start"),
      isReady: isOnPictures,
      press: does.showStart,
    },
    {
      ...letter(pageKey.result),
      does: word("strip.result"),
      isReady: isOnPictures,
      press: does.showResult,
    },
  ];
}

function waysToAnswer(does: Does, now: () => Now): Row[] {
  const isReady = (): boolean => now().isAnswering;
  return [
    ...verdicts.map((verdict) => ({
      ...letter(markOf[verdict].key),
      does: word(`verdict.${verdict}`),
      isReady,
      press: () => does.choose(verdict),
    })),
    { ...letter(pageKey.write), does: word("keys.write"), isReady, press: does.write },
    { ...letter(pageKey.keep), does: word("keys.keep"), isReady, press: does.keep },
    {
      keys: ["Backspace"],
      shown: word("key.backspace"),
      does: word("keys.undo"),
      isReady: () => isReady() && now().canUndo,
      press: does.undo,
    },
  ];
}

function waysToLook(plan: Plan, does: Does, { isOnPictures, isAnswering, now }: When): Row[] {
  const options = plan.questions.flatMap((question) => question.options);
  return [
    {
      ...letter(pageKey.play),
      does: word("option.play"),
      isOfUse: options.some(({ canBePlayed }) => canBePlayed),
      isReady: () => isAnswering() && now().canPlay,
      press: does.play,
    },
    {
      ...letter(pageKey.moment),
      does: word("keys.moment"),
      isOfUse: options.some(hasMoments),
      isReady: () => isOnPictures() && now().hasMoments,
      press: does.changeMoment,
    },
    {
      ...letter(pageKey.today),
      does: word("option.holdToday"),
      isOfUse: plan.questions.some((question) => todayIn(question) !== undefined),
      isReady: () => isAnswering() && now().hasToday,
      press: () => does.holdToday(true),
      letGo: () => does.holdToday(false),
    },
    {
      ...letter(pageKey.closer),
      does: word("keys.closer"),
      isOfUse: options.some(({ shows }) => shows.some(({ kind }) => kind === "picture")),
      isReady: () => isAnswering() && now().hasPictures,
      press: does.toggleCloser,
    },
    {
      ...letter(pageKey.enlarge),
      does: word("keys.enlarge"),
      isOfUse: options.some(({ shows }) => shows.some(isPage)),
      isReady: () => isAnswering() && now().hasPages,
      press: does.enlarge,
    },
    {
      keys: ["Escape"],
      shown: word("key.esc"),
      does: word("strip.back"),
      isReady: () => now().canGoBack,
      press: does.goBack,
    },
    { keys: ["?"], shown: "?", does: word("keys.list"), press: does.help },
  ];
}

/** What the mouse does, and the keys that only the game has. */
export function otherKeys({ game, questions }: Plan): readonly HelpRow[] {
  const pictures = word("keys.pictures");
  const playing = word("keys.playing");
  const shows = questions.flatMap(({ options }) => options.flatMap((option) => option.shows));
  const byMouse = [
    { shown: word("key.click"), does: word("keys.click"), group: pictures },
    { shown: word("key.wheel"), does: word("keys.wheel"), group: pictures },
  ];
  return [
    ...(shows.every(isPage) ? [] : byMouse),
    ...(game?.keys ?? []).map((row) => ({ ...row, group: playing })),
    ...(game?.commands ?? []).flatMap(({ key, words }) =>
      key ? [{ shown: key, does: words, group: playing }] : [],
    ),
  ];
}
