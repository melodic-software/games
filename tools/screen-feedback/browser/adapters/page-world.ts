import type { Point } from "../../core/shapes.ts";
import type { DrawnObjects } from "../adapter.ts";
import type { AdapterHere } from "./hear-adapter.ts";

export type AskedOfWorld =
  { readonly pause: boolean } | { readonly hitTest: Point } | { readonly getByName: string };
export const answerOf = (name: string): string => `${name}-answer`;

export function pageWorld(name: string): AdapterHere {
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
  function askThing(asked: AskedOfWorld): ReturnType<DrawnObjects["hitTest"]> {
    const said = ask(asked);
    return said === undefined ? undefined : JSON.parse(said);
  }
  return {
    pause: (isHeld) => void ask({ pause: isHeld }),
    objects: {
      hitTest: ({ x, y }) => askThing({ hitTest: { x, y } }),
      getByName: (wanted) => askThing({ getByName: wanted }),
    },
  };
}
