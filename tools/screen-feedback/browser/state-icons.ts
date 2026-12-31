import { type IconName, icon, type OwnIcon } from "@melodic-software/design-system";

import type { AgentNow } from "../core/agent-now.ts";
import type { Arrival } from "../core/deliver.ts";
import type { KnownComment } from "../core/query.ts";

const ring = "M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11";
const sent: OwnIcon = { name: "sent", lines: "M3 8.6 6.4 12 13 4.6" };
const read: OwnIcon = { name: "read", lines: "M1 8.6 4.4 12l6-6.8M7.4 11l1 1 6.6-7.4" };
const works: OwnIcon = { name: "works", lines: "M8 2.5A5.5 5.5 0 1 1 2.5 8" };
const lost: OwnIcon = { name: "lost", lines: "M8 2.3 14.2 13H1.8zM8 6.4v3.2M8 11.3v.1" };

const ofComment: Readonly<Record<KnownComment["status"] | "waiting", IconName | OwnIcon>> = {
  unsent: { name: "unsent", lines: ring },
  waiting: "versions",
  sent,
  read,
  "in-progress": works,
  done: { name: "done", lines: `${ring}M5.4 8.2l1.9 1.9 3.4-3.9` },
  declined: "no",
  question: "help",
  withdrawn: "undo",
};
const ofAgent: Readonly<Record<AgentNow["is"] | "lost", IconName | OwnIcon>> = {
  lost,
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
export type DeliveryNow =
  | Exclude<Arrival["is"], "taken">
  | "ready"
  | "sending"
  | "unsent"
  | "arrived"
  | "leftOut"
  | "notKept";
const ofDelivery: Readonly<Partial<Record<DeliveryNow, IconName | OwnIcon>>> = {
  sending: works,
  unsent: ofComment.unsent,
  arrived: ofComment.done,
};
export const iconOfDelivery = (is: DeliveryNow): SVGSVGElement => icon(ofDelivery[is] ?? lost);
export const iconOfComment = (status: keyof typeof ofComment): SVGSVGElement =>
  icon(ofComment[status]);
export const iconOfAgent = (is: AgentNow["is"] | "lost"): SVGSVGElement => icon(ofAgent[is]);
