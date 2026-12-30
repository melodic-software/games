import { nameOfVersion } from "../core/wire.ts";

interface Version {
  readonly number: number;
  readonly source: string;
}
export interface Versions {
  saved(script: string): void;
  /** The version that the person gets now. */
  tool(): string;
  /** This one has shown itself to the person. */
  works(version: number): void;
  /** This one threw. If it had not shown itself, the one before it comes back. */
  threw(version: number, error: string): void;
  /** Why the person does not have what was saved last. */
  problem(): string | undefined;
}

/**
 * Which version of the tool the person gets: the last one that was saved, or the last one that has
 * shown itself if that fails. What a page says can come late, so each sign counts for the version
 * that gave it and for no other.
 */
export function keepVersions(renewed: () => void): Versions {
  let last = 0;
  let current: Version | undefined;
  let hasShown = false;
  let lastShown: Version | undefined;
  let crash: string | undefined;
  // Why: one that failed is not in here, so it is never tried again.
  const usable = new Map<number, Version>();

  function use(version: Version): void {
    current = version;
    hasShown = false;
  }
  return {
    saved(script: string): void {
      last += 1;
      const source = `((VERSION) => {${script}\n})(${last});\n//# sourceURL=${nameOfVersion}${last}`;
      const version = { number: last, source };
      usable.set(last, version);
      crash = undefined;
      use(version);
      if (last > 1) {
        renewed();
      }
    },
    tool: (): string => current?.source ?? "",
    works(number: number): void {
      const version = usable.get(number);
      if (!version) {
        return;
      }
      lastShown = version;
      hasShown ||= version === current;
      for (const older of usable.keys()) {
        if (older < number) {
          usable.delete(older);
        }
      }
    },
    threw(number: number, error: string): void {
      const version = usable.get(number);
      const isNew = version === current ? !hasShown : version !== lastShown;
      if (!version || !isNew) {
        return;
      }
      usable.delete(number);
      if (version !== current) {
        return;
      }
      crash = error;
      if (version === lastShown) {
        lastShown = undefined;
      } else if (lastShown) {
        use(lastShown);
        renewed();
      }
    },
    problem(): string | undefined {
      const instead = lastShown ? "has the version before it" : "sees no tool";
      return (
        crash && `What was saved last fails when it starts, so the person ${instead}. ${crash}`
      );
    },
  };
}
