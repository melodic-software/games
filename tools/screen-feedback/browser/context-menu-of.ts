export interface ContextThing {
  readonly about: "mark" | "comment" | "callout" | "page";
  readonly id: string;
  /** The mark that was clicked, where its comment has several. */
  readonly target?: string;
  /** The comments of the other marks at the same point. */
  readonly others?: readonly string[];
}

export const contextMenuOf = (
  about: ContextThing["about"],
  id: string,
  target?: ContextThing["target"],
) => ({ "data-context-menu": about, "data-context-id": id, "data-context-target": target });
export function thingOf({ dataset }: HTMLElement): ContextThing {
  const { contextMenu: about, contextId: id = "", contextTarget: target } = dataset;
  return { about: about as ContextThing["about"], id, ...(target !== undefined && { target }) };
}
