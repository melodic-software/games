import type { Point } from "../../core/shapes.ts";
import type { Thing } from "../place.ts";
import type { PlaceHere } from "./hear-place.ts";

export type AskedOfWorld =
  { readonly hold: boolean } | { readonly at: Point } | { readonly find: string };
export const answerOf = (name: string): string => `${name}-answer`;

export function pageWorld(name: string): PlaceHere {
  function ask(asked: AskedOfWorld): string | undefined {
    let said: string | undefined;
    const hear = (event: Event): void => {
      said = (event as CustomEvent<string>).detail;
    };
    addEventListener(answerOf(name), hear);
    dispatchEvent(new CustomEvent(name, { detail: JSON.stringify(asked) }));
    removeEventListener(answerOf(name), hear);
    return said;
  }
  function askThing(asked: AskedOfWorld): Thing | undefined {
    const said = ask(asked);
    return said === undefined ? undefined : JSON.parse(said);
  }
  return {
    hold: (isHeld) => void ask({ hold: isHeld }),
    things: {
      at: ({ x, y }) => askThing({ at: { x, y } }),
      find: (wanted) => askThing({ find: wanted }),
    },
  };
}
