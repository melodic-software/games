import { constants } from "node:os";

/** The toolbox ends with this exit code. Without one, it is 1: the tool failed. */
export class Failure extends Error {
  readonly exitCode: number;

  constructor(exitCode: number, message: string) {
    super(message);
    this.exitCode = exitCode;
  }
}

const exitCodes = { wrongRequest: 2, missingHere: 3, beforeSignals: 128 };

export const wrongRequest = (message: string): Failure =>
  new Failure(exitCodes.wrongRequest, message);
export const missingHere = (message: string): Failure =>
  new Failure(exitCodes.missingHere, message);

/** A shell ends with this exit code when a signal stopped its program. */
export const exitCodeAfter = (signal: NodeJS.Signals): number =>
  exitCodes.beforeSignals + constants.signals[signal];

export const blockedBySandbox = (obstacle: string, evidence: string): Failure =>
  missingHere(
    `${obstacle} (${evidence}), probably because of a sandbox. Run the same command outside it, or give it to someone who can.`,
  );

/** Listens until everything is cleaned up, so that a second signal cannot cut the clean-up short. */
export function failWhenInterrupted(cleanUp: AsyncDisposableStack): Promise<never> {
  return new Promise((_, reject) => {
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
      const fail = () => reject(new Failure(exitCodeAfter(signal), `Stopped by ${signal}.`));
      process.on(signal, fail);
      cleanUp.defer(() => {
        process.off(signal, fail);
      });
    }
  });
}

/** The first failure comes first, and those of the clean-up follow. */
function listFailures(error: unknown): Error[] {
  return error instanceof SuppressedError
    ? [...listFailures(error.suppressed), ...listFailures(error.error)]
    : [error as Error];
}

const describeCleanUp = ({ message }: Error): string => `Cleaning up afterwards failed. ${message}`;

export const cleanUpWarnings = (error: unknown): string[] =>
  listFailures(error).map(describeCleanUp);

/** JavaScript reports only the last failure of a clean-up, and hides the one that came first. */
export function tellAll(error: unknown): Error {
  const [first, ...later] = listFailures(error);
  if (!first || later.length === 0) {
    return error as Error;
  }
  const exitCode = first instanceof Failure ? first.exitCode : 1;
  return new Failure(exitCode, [first.message, ...later.map(describeCleanUp)].join("\n"));
}
