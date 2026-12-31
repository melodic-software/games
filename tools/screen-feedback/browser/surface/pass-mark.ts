import type { Gesture, Mark } from "../../core/compose.ts";
import type { DocumentSession } from "../../core/wire.ts";
import { lookAt, whereIs } from "./look-at.ts";
import type { Finder } from "./resolve.ts";

interface Given {
  readonly host: HTMLElement;
  readonly finder: Finder;
  readonly session: DocumentSession;
}

export function passMark({ host, finder, session }: Given, mark: Mark, gesture: Gesture): boolean {
  const { target, about } = mark;
  const from =
    about?.type === "SpecificResource" && about.purpose === "linking" ? about : undefined;
  finder.forgetWords();
  finder.learn(target.selector);
  finder.learn(from?.selector);
  const look = lookAt({ target, from }, finder, host);
  if (look) {
    session.passMark({ mark, gesture, ...whereIs(look), windowWidth: innerWidth });
  }
  return look !== undefined;
}
