import { type IconName, icon, type OwnIcon } from "@melodic-software/design-system";

import type { AgentNow } from "../core/agent-now.ts";
import type { Arrival } from "../core/deliver.ts";
import type { KnownComment } from "../core/query.ts";

const ring = "M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11";
const sent: OwnIcon = { name: "sent", lines: "M3 8.6 6.4 12 13 4.6" };
const read: OwnIcon = { name: "read", lines: "M1 8.6 4.4 12l6-6.8M7.4 11l1 1 6.6-7.4" };
export const withdrawn: OwnIcon = {
  name: "withdrawn",
  lines: "M2.5 3.5h11v7.2H8.2L5 13.4v-2.7H2.5zM6.2 5.3l3.6 3.6M9.8 5.3 6.2 8.900",
};
export const bin: OwnIcon = {
  name: "bin",
  lines: "M3 4.5h10M6.3 4.5V3h3.4v1.5M4.4 4.5 5 13h6l.6-8.5",
};
export const eraser: OwnIcon = {
  name: "eraser",
  lines: "M6 13.200h7.500M2.600 10l6.600-6.800 4.200 4L7.400 13.200H5.700zM5.700 6.800l4.200 4",
};
const eye = "M1.8 8S4 3.8 8 3.8 14.2 8 14.2 8 12 12.2 8 12.2 1.8 8 1.8 8M8 6.2a1.8 1.8 0 1 0 0 3.6";
export const seen: OwnIcon = { name: "seen", lines: `${eye} 1.8 1.8 0 0 0 0-3.6` };
export const hidden: OwnIcon = { name: "hidden", lines: `${seen.lines}M3 13 13 3` };
const working: OwnIcon = { name: "working", lines: "M8 2.5A5.5 5.5 0 1 1 2.5 8" };
const warning: OwnIcon = { name: "warning", lines: "M8 2.3 14.2 13H1.8zM8 6.4v3.2M8 11.3v.1" };
const available: OwnIcon = {
  name: "available",
  lines:
    "M8 8h.1M5.6 10.4a3.4 3.4 0 0 1 0-4.8M10.4 5.6a3.4 3.4 0 0 1 0 4.8M3.4 12.6a6.5 6.5 0 0 1 0-9.2M12.6 3.4a6.5 6.5 0 0 1 0 9.2",
};

const ofComment: Readonly<Record<KnownComment["status"] | "waiting", IconName | OwnIcon>> = {
  unsent: { name: "unsent", lines: ring },
  waiting: "versions",
  sent,
  read,
  "in-progress": working,
  done: { name: "done", lines: `${ring}M5.4 8.2l1.9 1.9 3.4-3.9` },
  declined: "no",
  question: "help",
  withdrawn,
};
const ofAgent: Readonly<Record<AgentNow["is"] | "disconnected", IconName | OwnIcon>> = {
  disconnected: warning,
  available,
  unread: sent,
  read,
  working,
  "not-responding": "versions",
  offline: { name: "offline", lines: `${available.lines}M3 13 13 3` },
};
export type DeliveryNow =
  | Exclude<Arrival["status"], "accepted">
  | "ready"
  | "sending"
  | "unsent"
  | "arrived"
  | "leftOut"
  | "notKept";
const ofDelivery: Readonly<Partial<Record<DeliveryNow, IconName | OwnIcon>>> = {
  sending: working,
  unsent: ofComment.unsent,
  arrived: ofComment.done,
};
export const iconOfDelivery = (is: DeliveryNow): SVGSVGElement => icon(ofDelivery[is] ?? warning);
export const iconOfComment = (status: keyof typeof ofComment): SVGSVGElement =>
  icon(ofComment[status]);
export const iconOfAgent = (is: AgentNow["is"] | "disconnected"): SVGSVGElement =>
  icon(ofAgent[is]);
