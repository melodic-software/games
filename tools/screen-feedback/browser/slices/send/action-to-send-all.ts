import { whyNotSent } from "#core/sendable.ts";

import type { ContextAction, Desk } from "../../slice.ts";
import { word } from "../../strings.ts";

interface ToDo extends Pick<Desk, "drafts"> {
  readonly sendAll: () => void;
}

export const actionToSendAll = ({ drafts, sendAll }: ToDo): ContextAction => ({
  place: "context-menu",
  about: ["page"],
  section: "open",
  rowsOn: (_, { connection, drafts: written, state }) =>
    connection === "connected" &&
    written.some(
      (item) => whyNotSent(item, state, written) === undefined && !drafts.isBeingSent(item.id),
    )
      ? [{ words: word("send.all"), help: word("send.allHelp"), choose: sendAll }]
      : [],
});
