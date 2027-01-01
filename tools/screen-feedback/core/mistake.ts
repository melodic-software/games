export interface Fault {
  readonly reason: string;
  readonly allowed?: string;
}
export interface Mistake extends Fault {
  readonly place: string;
}

export const placed = (place: string, fault: Fault | undefined): Mistake[] =>
  fault ? [{ place, ...fault }] : [];

export const faultWithNames = (reason: string, names: readonly string[]): Fault =>
  names.length === 0 ? { reason } : { reason, allowed: names.join(", ") };
