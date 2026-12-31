import {
  type Box,
  clipToBounds,
  type Line,
  least,
  outOf,
  shared,
  slack,
  type WordBox,
} from "./text-boxes.ts";

export type TextFaultKind =
  "cut" | "spill" | "overlap" | "covered" | "lonely-word" | "split-word" | "loose-word";

export interface TextFault {
  readonly kind: TextFaultKind;
  readonly text: string;
  readonly where: string;
  readonly other?: string;
  readonly pixels: number;
}

export interface Translation {
  readonly testLanguage: string;
  readonly wordPattern: RegExp;
}

export interface HidingBound {
  readonly box: Box;
  readonly rolls: boolean;
  readonly rollsDown: boolean;
  readonly clientWidth: number;
  readonly clientHeight: number;
}

export interface EdgeBound {
  readonly box: Box;
  readonly isPainted: boolean;
}

export interface KeyCandidate {
  readonly otherWhere: string;
  readonly box: Box;
}

export interface MeasuredText {
  readonly nodeId: number;
  readonly where: string;
  readonly text: string;
  readonly toTranslate: string;
  readonly words: readonly WordBox[];
  readonly rollerId: number | undefined;
  readonly isStuck: boolean;
  readonly hidingBoxes: readonly HidingBound[];
  readonly edgeBoxes: readonly EdgeBound[];
  readonly buttonId: number | undefined;
  readonly buttonBox: Box | undefined;
  readonly keyBoxes: readonly KeyCandidate[];
}

export interface MeasuredField {
  readonly where: string;
  readonly text: string;
  readonly measuredWidth: number;
  readonly clientWidth: number;
  readonly paddingLeft: number;
  readonly paddingRight: number;
}

export interface MeasuredSpoken {
  readonly where: string;
  readonly attribute: string;
  readonly text: string;
}

export interface MeasuredPage {
  readonly lang: string;
  readonly windowBox: Box;
  readonly windowRollsDown: boolean;
  readonly texts: readonly MeasuredText[];
  readonly fields: readonly MeasuredField[];
  readonly spoken: readonly MeasuredSpoken[];
}

export interface OverlapCandidate {
  readonly lines: readonly Line[];
  readonly hidingBoxes: readonly HidingBound[];
  readonly rollerId: number | undefined;
  readonly isStuck: boolean;
}

const breaksInsideWords =
  /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}\p{sc=Thai}\p{sc=Lao}\p{sc=Khmer}\p{sc=Myanmar}]/u;

export const isTornWithoutDash = ({ word, boxes }: WordBox): boolean =>
  new Set(boxes.map(({ top }) => Math.round(top))).size > 1 &&
  !(/[-\u00ad/\u2013\u2014]/.test(word) || breaksInsideWords.test(word));

export function hasWordsOutsideBrackets(text: string, wordPattern: RegExp): boolean {
  let rest = text;
  while (/\[[^[\]]*\]/.test(rest)) {
    rest = rest.replaceAll(/\[[^[\]]*\]/g, " ");
  }
  const colorCode = /#[0-9a-f]{3,8}\b/gi;
  return wordPattern.test(rest.replaceAll(colorCode, " "));
}

export const isOnlySpoken = (
  hidingBoxes: readonly HidingBound[],
  lines: readonly Line[],
  windowBox: Box,
): boolean =>
  hidingBoxes.some(
    ({ clientWidth, clientHeight }) => Math.min(clientWidth, clientHeight) <= slack,
  ) ||
  lines.every(
    ({ right, bottom }) =>
      right < -(windowBox.right - windowBox.left) || bottom < -(windowBox.bottom - windowBox.top),
  );

export function cutPixels(
  lines: readonly Line[],
  hidingBoxes: readonly HidingBound[],
  windowBox: Box,
  windowRollsDown: boolean,
): number {
  let canRollDown = false;
  let off = 0;
  const judge = (box: Box): void => {
    for (const line of lines) {
      const { across, down } = outOf(line, box);
      off = Math.max(off, across, canRollDown ? 0 : down);
    }
  };
  for (const outer of hidingBoxes) {
    canRollDown ||= outer.rollsDown;
    judge(outer.box);
  }
  canRollDown ||= windowRollsDown;
  judge(windowBox);
  return off;
}

export function spillPixels(
  lines: readonly Line[],
  edgeBoxes: readonly EdgeBound[],
): number | undefined {
  return edgeBoxes
    .map(({ box, isPainted }) => {
      const offs = lines.map((line) => outOf(line, box));
      return Math.max(...offs.map(({ across, down }) => Math.max(across, isPainted ? down : 0)));
    })
    .find((most) => most > slack);
}

export function isLonelyLine(text: string, lines: readonly Line[]): boolean {
  const hasRoomForTwo = lines.some(({ words }) => words > 1);
  const endsWithOne = lines.length > 1 && lines.at(-1)?.words === 1;
  return hasRoomForTwo && endsWithOne && !breaksInsideWords.test(text);
}

export const fieldCutPixels = ({
  measuredWidth,
  clientWidth,
  paddingLeft,
  paddingRight,
}: MeasuredField): number => measuredWidth - (clientWidth - paddingLeft - paddingRight);

export const inView = (box: Box, hidingBoxes: readonly HidingBound[], windowBox: Box): Box =>
  clipToBounds(
    shared(box, windowBox),
    hidingBoxes.map((outer) => outer.box),
  );

const reachablePart = (box: Box, hidingBoxes: readonly HidingBound[]): Box =>
  clipToBounds(
    box,
    hidingBoxes.filter((outer) => !outer.rolls).map((outer) => outer.box),
  );

export function overlapArea(one: OverlapCandidate, other: OverlapCandidate): Box | undefined {
  const area = one.lines
    .flatMap((line) => other.lines.map((second) => shared(line, second)))
    .filter((box) => least(box) > 2 * slack)
    .map((box) => reachablePart(reachablePart(box, other.hidingBoxes), one.hidingBoxes))
    .find((box) => least(box) > 2 * slack);
  const staysWhileListRolls = one.rollerId !== other.rollerId || one.isStuck || other.isStuck;
  return !area || staysWhileListRolls ? undefined : area;
}
