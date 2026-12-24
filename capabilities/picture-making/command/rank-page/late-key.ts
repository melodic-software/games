import type { Press } from "./answer.ts";
import type { Command } from "./keys.ts";

/** The picture that fell into place by itself when its set was finished. */
export interface Fallen {
  readonly set: number;
  readonly number: number;
  /** When the set was finished, in milliseconds. */
  readonly at: number;
}

const millisecondsForLateKey = 600;

export function fallenNumber(
  pictures: readonly string[],
  presses: readonly Press[],
): number | undefined {
  const left = pictures.filter((id) => presses.every(({ picture }) => picture !== id));
  const [last] = left;
  return left.length === 1 && last ? pictures.indexOf(last) + 1 : undefined;
}

/** Whether a key was still meant for the set that has just gone: its last number, or X for its last picture. */
export function lateMeaning(
  command: Command,
  fallen: Fallen | undefined,
  at: number,
): "confirms" | "refuses" | "not-late" {
  if (!fallen || at - fallen.at > millisecondsForLateKey) {
    return "not-late";
  }
  if (command.does === "press" && command.number === fallen.number) {
    return "confirms";
  }
  return command.does === "none-left" ? "refuses" : "not-late";
}
