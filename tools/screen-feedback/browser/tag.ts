import { type Given, mistakeIn, readWritten } from "../core/settings.ts";
import type { Intake } from "./deliveries/intake.ts";

export interface Tag {
  readonly intake: Intake;
  /** Which version of the page this is. */
  readonly version?: string;
  /** Who reads the comments, in the words of the page. */
  readonly notice?: string;
  readonly settings: Given;
}
const issue = /^[1-9]\d*$/;

/** What the script tag says. Whoever wrote it learns of each mistake, so that no comment goes astray. */
export function readTag(written: Readonly<Record<string, string | undefined>>): Tag {
  const { repository, target, version, notice, endpoint = "/v1/intake", ...others } = written;
  const settings = Object.fromEntries(
    Object.entries(others).map(([name, text = ""]) => [name, readWritten(name, text)]),
  );
  const mistakes = [
    ...(repository ? [] : ['"repository" is missing. It is the owner and the name: example/app.']),
    ...(target === undefined || issue.test(target)
      ? []
      : [`"target" is the number of an issue or a pull request, not "${target}".`]),
    ...Object.entries(settings).flatMap(([name, value]) => mistakeIn(name, value) ?? []),
  ];
  if (!repository || mistakes.length > 0) {
    throw new Error(`The script tag of screen-feedback: ${mistakes.join(" ")}`);
  }
  return {
    intake: { endpoint, repository, ...(target !== undefined && { target: Number(target) }) },
    ...(version !== undefined && { version }),
    ...(notice !== undefined && { notice }),
    settings,
  };
}
