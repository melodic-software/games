import type { PlaceState, Places } from "../core/contracts.ts";
import type { KnownComment } from "../core/query.ts";
import { isHere } from "./surface/describe.ts";

const worthShowing: readonly PlaceState[] = ["unsure", "hidden", "shown"];

/** The mark that "Show the place" leads to: none on another page, or once its place is gone. */
export const placeToShow = (
  { comment, page }: Pick<KnownComment, "comment" | "page">,
  places: Places,
): string | undefined =>
  isHere(page)
    ? worthShowing
        .map((state) => comment.target.find(({ id }) => places[id] === state)?.id)
        .find((id) => id !== undefined)
    : undefined;
