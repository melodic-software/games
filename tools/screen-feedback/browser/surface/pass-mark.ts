import type { Gesture, Mark } from "../../core/compose.ts";
import type { Where } from "../../core/contracts.ts";
import type { DocumentSession } from "../../core/wire.ts";
import { lookAt, whereIs } from "./look-at.ts";
import type { Finder } from "./resolve.ts";

interface Given {
  readonly host: HTMLElement;
  readonly finder: Finder;
  readonly session: Pick<DocumentSession, "passMark">;
}

export function passMark(
  { host, finder, session }: Given,
  mark: Mark,
  gesture: Gesture,
  known?: Where,
): boolean {
  const { target, about } = mark;
  const from =
    about?.type === "SpecificResource" && about.purpose === "linking" ? about : undefined;
  finder.forgetWords();
  finder.learn(target);
  finder.learn(from);
  const look = lookAt({ target, from }, finder, host);
  const where = known ?? (look && whereIs(look));
  if (where) {
    session.passMark({
      mark,
      gesture,
      ...where,
      path: look?.path ?? "",
      viewport: { width: innerWidth, height: innerHeight },
    });
  }
  return where !== undefined;
}
