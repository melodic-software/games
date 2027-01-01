import type { KeyAction } from "@melodic-software/design-system";

import { pageKey } from "../../core/marks.ts";
import { hasMoments, type Plan } from "../../core/plan.ts";
import { word } from "../strings.ts";
import { noDifferenceKey } from "./question-page.ts";

export type BlindView = "start" | "question" | "closer" | "check" | "reveal";
interface Does {
  readonly preferNumber: (number: number) => void;
  readonly seeNoDifference: () => void;
  readonly write: () => void;
  readonly goOn: () => void;
  readonly stepQuestion: (by: number) => void;
  readonly stepOption: (by: number) => void;
  readonly changeMoment: () => void;
  readonly toggleCloser: () => void;
  readonly goBack: () => void;
  readonly showStart: () => void;
  readonly help: () => void;
}
type Row = Omit<KeyAction, "group"> & { readonly isOfUse?: boolean };

const letter = (key: string) => ({ keys: [key.toLowerCase()], shown: key });
const inGroup = (group: string, rows: readonly Row[]): KeyAction[] =>
  rows.filter(({ isOfUse = true }) => isOfUse).map((row) => ({ group, ...row }));

export function blindKeys(plan: Plan, does: Does, viewNow: () => BlindView): KeyAction[] {
  const during =
    (...views: readonly BlindView[]) =>
    (): boolean =>
      views.includes(viewNow());
  const isChoosing = during("question", "closer");
  const isOnTheWay = during("start", "question", "closer", "check");
  const most = Math.max(...plan.questions.map(({ options }) => options.length));
  const hasMany = plan.questions.length > 1;
  return [
    ...inGroup(word("answer.yours"), [
      {
        keys: Array.from({ length: most }, (_, index) => String(index + 1)),
        shown: `1–${most}`,
        does: word("blind.keys.prefer"),
        isReady: isChoosing,
        press: ({ key }) => does.preferNumber(Number(key)),
      },
      {
        keys: [noDifferenceKey],
        shown: noDifferenceKey,
        does: word("blind.noDifference"),
        isReady: isChoosing,
        press: does.seeNoDifference,
      },
      {
        ...letter(pageKey.write),
        does: word("blind.keys.write"),
        isReady: during("question"),
        press: does.write,
      },
    ]),
    ...inGroup(word("keys.goTo"), [
      {
        keys: ["Enter"],
        shown: word("key.enter"),
        does: word("keys.goOn"),
        isReady: isOnTheWay,
        press: does.goOn,
      },
      {
        keys: ["PageDown"],
        shown: word("key.pageDown"),
        does: word("keys.nextQuestion"),
        isOfUse: hasMany,
        isReady: isOnTheWay,
        press: () => does.stepQuestion(1),
      },
      {
        keys: ["PageUp"],
        shown: word("key.pageUp"),
        does: word("keys.lastQuestion"),
        isOfUse: hasMany,
        isReady: isOnTheWay,
        press: () => does.stepQuestion(-1),
      },
      {
        ...letter(pageKey.start),
        does: word("overview.before"),
        isReady: isOnTheWay,
        press: does.showStart,
      },
    ]),
    ...inGroup(word("keys.pictures"), [
      {
        ...letter(pageKey.closer),
        does: word("blind.keys.closer"),
        isReady: isChoosing,
        press: does.toggleCloser,
      },
      {
        keys: ["ArrowRight"],
        shown: "→",
        does: word("keys.nextOption"),
        isReady: during("closer"),
        press: () => does.stepOption(1),
      },
      {
        keys: ["ArrowLeft"],
        shown: "←",
        does: word("keys.lastOption"),
        isReady: during("closer"),
        press: () => does.stepOption(-1),
      },
      {
        ...letter(pageKey.moment),
        does: word("keys.moment"),
        isOfUse: plan.questions.some(({ options }) => options.some(hasMoments)),
        isReady: isChoosing,
        press: does.changeMoment,
      },
      {
        keys: ["Escape"],
        shown: word("key.esc"),
        does: word("blind.back"),
        isReady: during("closer", "check"),
        press: does.goBack,
      },
      { keys: ["?"], shown: "?", does: word("keys.list"), press: does.help },
    ]),
  ];
}
