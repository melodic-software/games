import { type Given, mistakeIn, readWritten, withChanges } from "../core/settings.ts";
import type { Intake } from "./deliveries/intake.ts";
import type { FilesOfAuthor } from "./files-of-author.ts";

export interface Tag {
  readonly intake: Intake;
  readonly replies?: string;
  readonly version?: string;
  readonly notice?: string;
  readonly files: FilesOfAuthor;
  readonly settings: Given;
}
const isNumberOfIssue = /^[1-9]\d*$/;

/**
 * Reads the script tag of a page that sends its comments to "endpoint". Whoever may read that
 * repository can read them. Of the URL of a page only the path goes along: each value of its
 * query and its fragment is hidden, their names stay. A path that has typed words, such as
 * /search/words, goes along as it is. "request" and "callouts" are files of the same site, a
 * request to the person and explanations of the page, in the formats of the commands with these
 * names. build-hosted.ts checks them. "replies" is the address of an event stream with the replies
 * to what this person sent.
 */
export function readTag(written: Readonly<Record<string, string | undefined>>): Tag {
  const { repository, issueNumber, version, notice, request, callouts, replies, ...rest } = written;
  const { endpoint = "/v1/intake", ...others } = rest;
  const given = Object.entries(others).map(([name, text = ""]) => readWritten(name, text));
  const mistakes = [
    ...(repository ? [] : ['"repository" is missing. It is the owner and the name: example/app.']),
    ...(issueNumber === undefined || isNumberOfIssue.test(issueNumber)
      ? []
      : [`"issue-number" is the number of an issue or a pull request, not "${issueNumber}".`]),
    ...given.flatMap(({ name, value }) => mistakeIn(name, value) ?? []),
  ];
  if (!repository || mistakes.length > 0) {
    throw new Error(`The script tag of screen-feedback: ${mistakes.join(" ")}`);
  }
  return {
    intake: {
      endpoint,
      repository,
      ...(issueNumber === undefined
        ? { kind: "new-issue" }
        : { kind: "issue", issueNumber: Number(issueNumber) }),
    },
    ...(replies !== undefined && { replies }),
    ...(version !== undefined && { version }),
    ...(notice !== undefined && { notice }),
    files: {
      ...(request !== undefined && { request }),
      ...(callouts !== undefined && { callouts }),
    },
    settings: given.reduce<Given>(
      (all, { name, value }) => withChanges(all, { [name]: value }),
      {},
    ),
  };
}
