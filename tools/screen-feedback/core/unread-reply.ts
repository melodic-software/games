import type { AgentReply } from "./generated/feedback-log.ts";
import { newestOf } from "./log.ts";
import type { KnownComment } from "./query.ts";
import type { LastRead } from "./stored.ts";

export const isStep = (item: AgentReply): boolean => item["sf:status"] === "in-progress";

type Answered = Pick<KnownComment, "comment" | "thread">;
const repliesTo = ({ thread }: Answered): AgentReply[] =>
  thread?.messages.flatMap((one) => (one.by === "agent" ? [one.item] : [])) ?? [];
const newestTime = (all: readonly AgentReply[]): string =>
  newestOf(all.map(({ created }) => created));

export const timeOfLastReply = (known: Answered): string => newestTime(repliesTo(known));
export const hasUnreadReply = (known: Answered, lastRead: LastRead): boolean =>
  newestTime(repliesTo(known).filter((item) => !isStep(item))) > (lastRead[known.comment.id] ?? "");
