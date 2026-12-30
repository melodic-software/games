import type { AskedOfPage } from "../../core/asked.ts";
import type { DocumentSession } from "../../core/wire.ts";

type OfFiles = "keepFile" | "readFile" | "takePicture";

/** All but the hearing and the files, for each way on which a document asks and gets an outcome. */
export function sessionByAsking(
  ask: (asked: AskedOfPage) => Promise<unknown>,
): Omit<DocumentSession, "open" | OfFiles> {
  const act = async (asked: AskedOfPage): Promise<void> => void (await ask(asked));
  const say = (asked: AskedOfPage): void => void act(asked).catch(() => undefined);
  return {
    used: () => say({ type: "used" }),
    check: () => say({ type: "check" }),
    setWriting: (writing) => say({ type: "writing", ...(writing && { writing }) }),
    useTool: (tool) => say({ type: "tool", ...(tool !== undefined && { tool }) }),
    passMark: (made) => say({ type: "mark", made }),
    passMoved: (moved) => act({ type: "moved", moved }),
    passFrameMoved: () => say({ type: "frame-moved" }),
    passStyle: (shown) => say({ type: "style", shown }),
    passPlaces: (places) => say({ type: "places", places }),
    goTo: (target) => say({ type: "go-to", target }),
    set: (name, value) => act({ type: "set", name, value }),
    keep: (item) => act({ type: "keep", item }),
    drop: (id) => act({ type: "drop", id }),
    send: (ids) => act({ type: "send", ids }),
  };
}
