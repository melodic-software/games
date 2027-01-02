import type { Passed, Push, SessionState } from "./contracts.ts";
import { withEvent } from "./recent.ts";

export function shownAfter(
  shown: SessionState,
  push: Exclude<Push, { type: "session-state" }>,
): SessionState {
  const without = (dropped: string) => shown.drafts.filter(({ id }) => id !== dropped);
  switch (push.type) {
    case "event":
      return { ...shown, events: [...shown.events, push.event] };
    case "replaced": {
      const { type: _type, ...stored } = push;
      return { ...shown, ...stored };
    }
    case "version":
      return { ...shown, isOutdated: push.isOutdated };
    case "kept":
      return { ...shown, drafts: [...without(push.item.id), push.item] };
    case "dropped":
      return { ...shown, drafts: without(push.id) };
    case "numbered":
      return { ...shown, numberedComments: [...shown.numberedComments, push.numbered] };
    case "read":
      return { ...shown, lastRead: { ...shown.lastRead, [push.comment]: push.time } };
    case "presences":
      return { ...shown, presences: push.presences };
    case "editor": {
      const { writing: _before, ...others } = shown;
      return push.writing === undefined ? others : { ...others, writing: push.writing };
    }
    case "tool": {
      const { tool: _before, ...others } = shown;
      return push.tool === undefined ? others : { ...others, tool: push.tool };
    }
    case "happened":
      return { ...shown, recent: withEvent(shown.recent, push.happened) };
    case "hidden":
      return { ...shown, hiddenComments: push.hiddenComments };
    case "filter":
      return { ...shown, filter: push.filter };
    case "sorting":
      return { ...shown, sorting: push.sorting };
    case "settings":
      return { ...shown, settings: push.settings };
    case "mark":
    case "moved":
    case "places":
      return shown;
    default:
      return afterPassed(shown, push);
  }
}
const afterPassed = (shown: SessionState, _push: Passed): SessionState => shown;
