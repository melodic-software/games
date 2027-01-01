export interface Fault {
  readonly reason: string;
  readonly allowed?: string;
}
export class WrongRequest extends Error {}

export interface Mistake extends Fault {
  readonly place: string;
}

export const lineFor = ({ place, reason, allowed }: Mistake): string =>
  `${place}: ${reason}${allowed === undefined ? "" : ` Allowed: ${allowed}.`}`;

export const placed = (place: string, fault: Fault | undefined): Mistake[] =>
  fault ? [{ place, ...fault }] : [];

export const faultWithNames = (reason: string, names: readonly string[]): Fault =>
  names.length === 0 ? { reason } : { reason, allowed: names.join(", ") };
