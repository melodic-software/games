import { nameOfVersion } from "../core/wire.ts";

/** Which version of the tool the person gets. */
export function keepVersions(renewed: () => void) {
  let number = 0;
  let current = "";
  let working: string | undefined;
  let crash: string | undefined;
  return {
    saved(script: string): void {
      number += 1;
      crash = undefined;
      current = `((VERSION) => {${script}\n})(${number});\n//# sourceURL=${nameOfVersion}${number}`;
      if (number > 1) {
        renewed();
      }
    },
    tool: (): string => current,
    works(_version?: number): void {
      working = current;
    },
    threw(error: string, _version?: number): void {
      if (current === working) {
        return;
      }
      crash = error;
      if (working) {
        current = working;
        working = undefined;
        renewed();
      }
    },
    problem(): string | undefined {
      const instead = working ? "has the version before it" : "sees no tool";
      return (
        crash && `What was saved last fails when it starts, so the person ${instead}. ${crash}`
      );
    },
  };
}
