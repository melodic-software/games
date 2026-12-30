import type { Asked, DocumentSession } from "../../core/wire.ts";

/** Everything but the hearing, for each way on which a document asks and gets an outcome. */
export function sessionByAsking(
  ask: (asked: Asked) => Promise<void>,
): Omit<DocumentSession, "open"> {
  const say = (asked: Asked): void => void ask(asked).catch(() => undefined);
  return {
    used: () => say({ type: "used" }),
    check: () => say({ type: "check" }),
    setWriting: (writing) => say({ type: "writing", ...(writing && { writing }) }),
    useTool: (tool) => say({ type: "tool", ...(tool !== undefined && { tool }) }),
    passMark: (made) => say({ type: "mark", made }),
    passMoved: (moved) => ask({ type: "moved", moved }),
    passFrameMoved: () => say({ type: "frame-moved" }),
    passStyle: (shown) => say({ type: "style", shown }),
    passPlaces: (places) => say({ type: "places", places }),
    goTo: (target) => say({ type: "go-to", target }),
    set: (name, value) => ask({ type: "set", name, value }),
    keep: (item) => ask({ type: "keep", item }),
    drop: (id) => ask({ type: "drop", id }),
    send: (ids) => ask({ type: "send", ids }),
  };
}
