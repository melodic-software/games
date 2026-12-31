import type { AskByKind, KindName, RequestKind } from "./request-kinds/kind.ts";
import { mark } from "./request-kinds/mark.ts";
import { number } from "./request-kinds/number.ts";
import { one } from "./request-kinds/one.ts";
import { some } from "./request-kinds/some.ts";
import { words } from "./request-kinds/words.ts";

export const requestKinds: { readonly [Name in KindName]: RequestKind<Name> } = {
  one,
  some,
  number,
  words,
  mark,
};

export const kindOf = <Name extends KindName>(
  ask: AskByKind[Name] & { readonly kind: Name },
): RequestKind<Name> => requestKinds[ask.kind];
