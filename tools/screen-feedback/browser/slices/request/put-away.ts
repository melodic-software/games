import { make } from "@melodic-software/design-system";

import { isAboutRequest, type RequestThread } from "#core/log.ts";
import { type RequestNow, timeOfLastMessage } from "#core/request-now.ts";

import { quietButton } from "../../keys.ts";
import type { Desk, PanelPart, View } from "../../slice.ts";
import { word } from "../../strings.ts";

export function requestsPutAway(
  session: Pick<Desk<"markRead">["session"], "markRead">,
  { redraw, turnTo }: { redraw(): void; turnTo(request: string): void },
) {
  let opened: string | undefined;
  let away: string | undefined;
  const key = quietButton(
    { words: word("request.showAgain"), help: word("request.showAgainHelp") },
    () => {
      opened = away;
      turnTo(away ?? "");
    },
  );
  const node = make("div", { hidden: true }, key);
  const part: PanelPart = { node, place: "body", show: () => undefined };
  const isAway = (
    { isFinished, request: { id } }: RequestNow,
    { state, lastRead }: Pick<View, "state" | "lastRead">,
  ): boolean => {
    const thread = state.threads.get(id);
    return (
      isFinished &&
      id !== opened &&
      thread !== undefined &&
      isAboutRequest(thread) &&
      timeOfLastMessage(thread) <= (lastRead[id] ?? "")
    );
  };
  return {
    part,
    keepOpen(request: string): void {
      opened = request;
    },
    async putAway(thread: RequestThread): Promise<void> {
      await session.markRead(thread.request.id, timeOfLastMessage(thread));
      opened = undefined;
      redraw();
    },
    without(all: readonly RequestNow[], view: Pick<View, "state" | "lastRead">): RequestNow[] {
      away = all.findLast((one) => isAway(one, view))?.request.id;
      node.hidden = away === undefined;
      return all.filter((one) => !isAway(one, view));
    },
  };
}
