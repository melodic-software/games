import type { PersonSession } from "./contracts.ts";
import { Refused } from "./refused.ts";
import type { Asked, Outcome } from "./wire.ts";

// Why: these need to know where a document is, so each way to a document answers them itself.
type OfDocument = "check" | "mark" | "moved" | "open" | "used";
export type AskedOfPerson = Exclude<Asked, { readonly type: OfDocument }>;

/** Does what a document asks for, whatever way it came. */
export async function act(person: PersonSession, asked: AskedOfPerson): Promise<void> {
  switch (asked.type) {
    case "writing":
      return person.setWriting(asked.writing);
    case "tool":
      return person.useTool(asked.tool);
    case "frame-moved":
      return person.passFrameMoved();
    case "style":
      return person.passStyle(asked.shown);
    case "places":
      return person.passPlaces(asked.places);
    case "go-to":
      return person.goTo(asked.target);
    case "set":
      return person.set(asked.name, asked.value);
    case "keep":
      return person.keep(asked.item);
    case "drop":
      return person.drop(asked.id);
    case "send":
      return person.send(asked.ids);
  }
}

/** The same for a tool that is in one document only, so a mark is where that document says. */
export async function actForPage(person: PersonSession, asked: Asked): Promise<void> {
  switch (asked.type) {
    case "open":
    case "used":
    case "check":
      return;
    case "mark":
      return person.passMark(asked.made);
    case "moved":
      return person.passMoved(asked.moved);
    default:
      return act(person, asked);
  }
}

/** A refusal travels as a code. Any other error stays on this side, and is told to whoever looks after the program. */
export async function outcomeOf(
  done: Promise<void>,
  failed: (error: unknown) => void,
): Promise<Outcome> {
  try {
    await done;
    return { isDone: true };
  } catch (error) {
    if (error instanceof Refused) {
      const { reason, about } = error;
      return { isDone: false, refused: { reason, about } };
    }
    failed(error);
    return { isDone: false };
  }
}

/** The other end: the outcome as whoever asked would have met it without a way between. */
export function errorIn(outcome: Outcome): Error | undefined {
  if (outcome.isDone) {
    return undefined;
  }
  const { refused } = outcome;
  return refused ? new Refused(refused.reason, refused.about) : new Error("It was not stored.");
}
