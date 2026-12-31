import type { Push, SessionState } from "../core/contracts.ts";
import { emptyState, merge, type State } from "../core/log.ts";
import { shownAfter } from "../core/session-state.ts";

export interface Known {
  readonly sessionState: SessionState;
  readonly state: State;
}
type Change = Exclude<Push, { type: "session-state" }>;

export const knownFrom = (sessionState: SessionState): Known => ({
  sessionState,
  state: merge(emptyState, sessionState.events),
});
export const knownAfter = ({ sessionState, state }: Known, push: Change): Known => ({
  sessionState: shownAfter(sessionState, push),
  state: stateAfter(state, push),
});
function stateAfter(state: State, push: Change): State {
  switch (push.type) {
    case "event":
      return merge(state, [push.event]);
    case "replaced":
      return merge(emptyState, push.events);
    default:
      return state;
  }
}
