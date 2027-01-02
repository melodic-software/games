import { newComment, newIdAlsoOnPlainHttp } from "./annotation.ts";
import { withKind } from "./comment-kind.ts";
import type { Comment } from "./generated/feedback-log.ts";
import { coveredBy, objectNamed } from "./selectors.ts";
import { withText } from "./text.ts";

/** An object of the page with its anchor, as "hitTest" gave them. */
export interface MarkedPlace {
  readonly name: string;
  readonly anchor?: unknown;
}
interface Said {
  readonly text: string;
  readonly kind?: string;
}

export function commentAtPlace(
  page: string,
  { name, anchor }: MarkedPlace,
  { text, kind }: Said,
): Comment {
  const comment = newComment({
    type: "SpecificResource",
    id: newIdAlsoOnPlainHttp(),
    source: page,
    selector: [{ type: "CssSelector", value: ":root" }],
    "sf:covers": [
      objectNamed({ name, anchor: anchor === undefined ? undefined : JSON.stringify(anchor) }),
    ],
  });
  const said = withText(comment, text);
  return kind === undefined ? said : withKind(said, kind);
}

export function markedPlaceOf({ target: [first] }: Comment): MarkedPlace | undefined {
  const [object] = coveredBy(first).objects;
  return (
    object && {
      name: object.name,
      ...(object.anchor !== undefined && { anchor: JSON.parse(object.anchor) }),
    }
  );
}
