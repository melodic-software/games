import { type IconName, icon, type OwnIcon } from "@melodic-software/design-system";

import type { AgentNow } from "../core/agent-now.ts";
import type { KnownComment } from "../core/query.ts";

const ring = "M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11";
const sent: OwnIcon = { name: "sent", lines: "M3 8.6 6.4 12 13 4.6" };
const read: OwnIcon = { name: "read", lines: "M1 8.6 4.4 12l6-6.8M7.4 11l1 1 6.6-7.4" };
/** What was said is taken back. */
export const withdrawn: OwnIcon = {
  name: "withdrawn",
  lines: "M2.5 3.5h11v7.2H8.2L5 13.4v-2.7H2.5zM6.2 5.3l3.6 3.6M9.8 5.3 6.2 8.900",
};
const works: OwnIcon = { name: "works", lines: "M8 2.5A5.5 5.5 0 1 1 2.5 8" };

// Why: each state has a form of its own, so nobody has to tell colors apart.
const ofComment: Readonly<Record<KnownComment["status"], IconName | OwnIcon>> = {
  unsent: { name: "unsent", lines: ring },
  sent,
  received: read,
  working: works,
  done: { name: "done", lines: `${ring}M5.4 8.2l1.9 1.9 3.4-3.9` },
  declined: "no",
  question: "help",
  withdrawn,
};
const ofAgent: Readonly<Record<AgentNow["is"] | "lost", IconName | OwnIcon>> = {
  lost: { name: "lost", lines: "M8 2.3 14.2 13H1.8zM8 6.4v3.2M8 11.3v.1" },
  listens: {
    name: "listens",
    lines:
      "M8 8h.1M5.6 10.4a3.4 3.4 0 0 1 0-4.8M10.4 5.6a3.4 3.4 0 0 1 0 4.8M3.4 12.6a6.5 6.5 0 0 1 0-9.2M12.6 3.4a6.5 6.5 0 0 1 0 9.2",
  },
  unread: sent,
  read,
  works,
  silent: "versions",
  away: "versions",
};
export const iconOfComment = (status: KnownComment["status"]): SVGSVGElement =>
  icon(ofComment[status]);
export const iconOfAgent = (is: AgentNow["is"] | "lost"): SVGSVGElement => icon(ofAgent[is]);
