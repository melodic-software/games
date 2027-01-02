import type { MenuRow } from "@melodic-software/design-system";

import type { PlaceState } from "#core/contracts.ts";

import type { ContextAction, View } from "../../slice.ts";
import { word } from "../../strings.ts";

interface CalloutNow {
  readonly name: string;
  readonly letter: string;
  readonly isExpanded: boolean;
  readonly place: PlaceState | undefined;
}
interface ToDo {
  readonly calloutNow: (id: string) => CalloutNow | undefined;
  readonly expand: (id: string) => void;
  readonly collapse: (id: string) => void;
  readonly comment: (id: string) => void;
  readonly showPlace: (id: string) => void;
}

export function actionsOnCallout(desk: ToDo): readonly ContextAction[] {
  const { calloutNow, expand, collapse, comment, showPlace } = desk;
  const actionWith = (
    rowOf: (now: CalloutNow, id: string, view: View) => MenuRow | undefined,
  ): ContextAction => ({
    place: "context-menu",
    about: ["callout"],
    section: "open",
    nameOf: ({ id }) => calloutNow(id)?.name,
    rowsOn({ id }, view) {
      const now = calloutNow(id);
      const row = now && rowOf(now, id, view);
      return row ? [row] : [];
    },
  });
  return [
    actionWith(({ isExpanded }, id) =>
      isExpanded
        ? { words: word("panel.collapse"), choose: () => collapse(id) }
        : { words: word("panel.expand"), choose: () => expand(id) },
    ),
    actionWith(({ letter }, id) => ({
      words: word("callout.comment", { letter }),
      choose: () => comment(id),
    })),
    actionWith(({ place }, id, { connection }) =>
      place === "hidden" && connection === "connected"
        ? { words: word("thread.showPlace"), choose: () => showPlace(id) }
        : undefined,
    ),
  ];
}
