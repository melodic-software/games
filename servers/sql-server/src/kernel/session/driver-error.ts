import type { OutcomeCode } from "../policy/outcomes.ts";

export interface DriverErrorOptions {
  readonly kind: string;
  readonly number?: number | undefined;
  readonly transient?: boolean | undefined;
  readonly code?: string | undefined;
  readonly closed?: Promise<unknown> | undefined;
}

export class DriverError extends Error {
  readonly kind: string;
  readonly number: number | undefined;
  readonly transient: boolean;
  declare readonly code?: string;
  declare closed?: Promise<unknown>;
  declare closing?: Promise<unknown>;
  declare outcome?: OutcomeCode;
  declare environment?: string;
  declare sent?: boolean;
  declare statement?: number;

  constructor(
    message: string,
    { kind, number, transient = false, code, closed }: DriverErrorOptions,
  ) {
    super(message);
    this.name = "DriverError";
    this.kind = kind;
    this.number = number;
    this.transient = transient;
    if (code !== undefined) {
      this.code = code;
    }
    if (closed !== undefined) {
      this.closed = closed;
    }
  }
}
