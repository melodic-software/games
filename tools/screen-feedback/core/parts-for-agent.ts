/** The parts of the page that a command of the agent needs. A part that is not in this list takes its commands with it. */
export const partsForAgent = ["request", "callouts"] as const;
export type PartForAgent = (typeof partsForAgent)[number];
