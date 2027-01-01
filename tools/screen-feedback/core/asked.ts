import type { HostCalls, PersonSession } from "./contracts.ts";
import { Refused } from "./refused.ts";
import type { Asked, Done, Outcome } from "./wire.ts";

type OfDocument = "check" | "mark" | "moved" | "open" | "typed" | "used";
type OfFiles = "keep-file" | "read-file" | "picture" | "zoom";
export type AskedOfPerson = Exclude<Asked, { readonly type: OfDocument | OfFiles }>;
export type AskedOfPage = Exclude<Asked, { readonly type: OfFiles }>;
type AllButHost = Omit<PersonSession, keyof HostCalls>;
export type Found = Omit<Done, "isDone">;

export async function act(person: AllButHost, asked: AskedOfPerson): Promise<void> {
  switch (asked.type) {
    case "writing":
      return person.setWriting(asked.writing);
    case "unsaved":
      return person.setUnsaved(asked.unsaved);
    case "tool":
      return person.useTool(asked.tool);
    case "acted":
      return person.tellHappened({ name: "actions", event: asked.action });
    case "hide":
      return person.hide(asked.comments);
    case "filter":
      return person.filter(asked.filter);
    case "sorting":
      return person.sort(asked.sorting);
    case "seen":
      return person.tellSeen(asked.comment, asked.time);
    case "frame-moved":
      return person.passFrameMoved();
    case "style":
      return person.passStyle(asked.shown);
    case "places":
      return person.passPlaces(asked.places);
    case "go-to":
      return person.goTo(asked.target);
    case "open-comment":
      return person.openComment(asked.comment);
    case "set":
      return person.set(asked.name, asked.value);
    case "keep":
      return person.keep(asked.edit);
    case "drop":
      return person.drop(asked.edit);
    case "send":
      return person.send(asked.ids);
    case "withdraw":
      return person.withdraw(asked.id);
    case "clear":
      return person.clear();
  }
}

export async function actForPage(person: AllButHost, asked: AskedOfPage): Promise<void> {
  switch (asked.type) {
    case "open":
    case "used":
    case "check":
    case "typed":
      return;
    case "mark":
      return person.passMark({ ...asked.made, from: { x: 0, y: 0, scale: 1 } });
    case "moved":
      return person.passMoved(asked.moved);
    default:
      return act(person, asked);
  }
}

export async function outcomeOf(
  done: Promise<Found | undefined>,
  failed: (error: unknown) => void,
): Promise<Outcome> {
  try {
    return { isDone: true, ...(await done) };
  } catch (error) {
    if (error instanceof Refused) {
      const { reason, about } = error;
      return { isDone: false, refused: { reason, about } };
    }
    failed(error);
    return { isDone: false };
  }
}

export function errorOf({ refused }: Exclude<Outcome, Done>): Error {
  return refused ? new Refused(refused.reason, refused.about) : new Error("It was not stored.");
}
