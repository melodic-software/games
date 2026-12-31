import type { Push, SessionState } from "./contracts.ts";
import { withEvent } from "./recent.ts";

export function shownAfter(
  shown: SessionState,
  push: Exclude<Push, { type: "session-state" }>,
): SessionState {
  const without = (dropped: string) => shown.unsent.filter(({ id }) => id !== dropped);
  switch (push.type) {
    case "fact":
      return { ...shown, facts: [...shown.facts, push.fact] };
    case "replaced":
      return { ...shown, facts: push.facts, numberedComments: push.numberedComments };
    case "version":
      return { ...shown, isOutdated: push.isOutdated };
    case "kept":
      return { ...shown, unsent: [...without(push.item.id), push.item] };
    case "dropped":
      return { ...shown, unsent: without(push.id) };
    case "numbered":
      return {
        ...shown,
        numberedComments: [...shown.numberedComments, push.numbered],
      };
    case "presence":
      return { ...shown, presence: push.presence };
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
    case "settings":
      return { ...shown, settings: push.settings };
    case "mark":
    case "moved":
    case "frame-moved":
    case "style":
    case "places":
    case "go-to":
    case "open-comment":
      return shown;
  }
}
