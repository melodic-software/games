import type { AskByKind, KindName } from "#core/request-kinds/kind.ts";

import { mark } from "./ask-mark.ts";
import { number } from "./ask-number.ts";
import { one, some } from "./ask-options.ts";
import type { AskActs, AskView, ViewOfKind } from "./ask-view.ts";
import { words } from "./ask-words.ts";

const views: { readonly [Name in KindName]: ViewOfKind<Name> } = { one, some, number, words, mark };

export const viewOf = <Name extends KindName>(
  ask: AskByKind[Name] & { readonly kind: Name },
  acts: AskActs,
): AskView => views[ask.kind](ask, acts);
