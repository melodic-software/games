import { wrongRequest } from "@melodic-software/browser-launcher/command-error.ts";

import { type Change, type Pair, type Scheme, schemes } from "../core/review.ts";
import type { PictureCaptions } from "./generated/picture-captions.ts";

export type Caption = PictureCaptions["changes"][number];
interface Given {
  readonly before: readonly string[];
  readonly after: readonly string[];
  readonly captions: readonly Caption[];
  readonly isSame: (name: string) => boolean;
  readonly addressOf: (side: "before" | "after", name: string) => string;
}
interface Taken {
  readonly name: string;
  readonly picture: string;
  readonly isSame: boolean;
  readonly pair: Pair;
}

const withoutEnding = (name: string): string => name.replace(/\.[^./]+$/, "");
const scheme = new RegExp(`(^|/)(${schemes.join("|")})-([^/]+)$`);
const schemeOf = (name: string): Scheme | undefined => scheme.exec(name)?.[2] as Scheme | undefined;
const pictureOf = (name: string): string => withoutEnding(name).replace(scheme, "$1$3");

const rankOf = ({ scheme }: Pair): number => (scheme ? schemes.indexOf(scheme) : 0);

/** One change for each picture, those with a caption first. Pictures that are the same are left out. */
export function planReview({ before, after, captions, isSame, addressOf }: Given): Change[] {
  const [old, now] = [new Set(before), new Set(after)];
  const all = [...old.union(now)]
    .toSorted((one, other) => one.localeCompare(other))
    .map((name): Taken => {
      const isInBoth = old.has(name) && now.has(name);
      return {
        name: withoutEnding(name),
        picture: pictureOf(name),
        isSame: isInBoth && isSame(name),
        pair: {
          scheme: schemeOf(name),
          before: old.has(name) ? addressOf("before", name) : undefined,
          after: now.has(name) ? addressOf("after", name) : undefined,
        },
      };
    });
  const told = captions.map(({ picture, title = picture, words = "", area }) => {
    const taken = all.filter((one) => [one.picture, one.name].includes(picture));
    if (taken.length === 0) {
      throw wrongRequest(`Neither folder has a picture ${picture}.`);
    }
    return { picture, title, words, area, taken };
  });
  const isTold = new Set(told.flatMap(({ taken }) => taken));
  const others = Map.groupBy(
    all.filter((one) => !isTold.has(one)),
    (one) => one.picture,
  );
  const untold = [...others]
    .filter(([, taken]) => !taken.every((one) => one.isSame))
    .toSorted(([one], [other]) => one.localeCompare(other))
    .map(([picture, taken]) => ({ picture, title: picture, words: "", area: undefined, taken }));
  return [...told, ...untold].map(({ taken, ...about }) => ({
    ...about,
    pairs: taken.map(({ pair }) => pair).toSorted((one, other) => rankOf(one) - rankOf(other)),
  }));
}
