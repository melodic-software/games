import { type Item, isResponse, type Some } from "./annotation.ts";
import { isAboutRequest, type State, threadIdOf } from "./log.ts";

type Known = Pick<State, "threads">;
type Agent = string | undefined;

/** The agents whose requests these items answer. The one without a name is undefined. */
export const agentsAskedBy = ({ threads }: Known, items: readonly Item[]): ReadonlySet<Agent> =>
  new Set(
    items.flatMap((item) => {
      const thread = threads.get(threadIdOf(item));
      return thread && isAboutRequest(thread) ? [thread.request.creator.name] : [];
    }),
  );

/** What answers no request is for every agent. */
export const isFor = (agents: ReadonlySet<Agent>, agent: Agent): boolean =>
  agents.size === 0 || agents.has(agent);

/** Parts what is sent in one go, so that an agent with a name acknowledges only what is its own. */
export function apartByAgent(state: Known, items: Some<Item>): Some<Item>[] {
  const nameFor = (item: Item): Agent => [...agentsAskedBy(state, [item])][0];
  const inAnswers = new Map(
    items
      .filter(isResponse)
      .flatMap((response) =>
        response["sf:response"].answers
          .flatMap((answer) => ("comments" in answer && answer.comments) || [])
          .map((comment) => [comment, nameFor(response)] as const),
      ),
  );
  const byAgent = Map.groupBy(items, (item) => nameFor(item) ?? inAnswers.get(threadIdOf(item)));
  return [...byAgent.values()] as Some<Item>[];
}
