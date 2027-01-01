import { stripVTControlCharacters } from "node:util";

import type { Refused } from "../../core/refused.ts";
import { withoutSecretsIn } from "../../core/url.ts";
import type { Request } from "../requests.ts";
import { exitCodes, type Response, refusal } from "../responses.ts";
import { hints } from "./hints.ts";

export type Failed = Error & { readonly exitCode?: number };

export function whyNotOpen(
  { message, exitCode }: Failed,
  { attach }: Extract<Request, { word: "open" }>,
): Response {
  const [reason = ""] = stripVTControlCharacters(message).split("\n");
  const said = `The page is not open: ${withoutSecretsIn(reason)}`;
  const canAttach = exitCode === exitCodes.missingHere && !attach;
  return refusal(canAttach ? `${said} ${hints.inOpenBrowser}` : said, undefined, exitCode);
}

export function explain(
  { reason, about, others }: Refused,
  keyOf: (comment: string) => string,
): Response {
  switch (reason) {
    case "batch-not-acknowledged":
      return refusal(
        "The person has said something that you have not read. Read and acknowledge it first. Nothing was changed.",
        ["listen"],
      );
    case "batch-unknown":
      return refusal(`There is no batch ${about}.`, ["listen"]);
    case "comment-withdrawn":
      return refusal(`The person took comment ${keyOf(about)} back. Nothing was stored.`, [
        "listen",
      ]);
    case "request-withdrawn":
      return refusal(`Request ${keyOf(about)} is withdrawn. Nothing was stored.`, ["listen"]);
    case "no-words":
      return refusal(`Say why for comment ${keyOf(about)}. Nothing was stored.`);
    case "comment-unknown":
      return refusal(
        `Comment ${keyOf(about)} is not in the log: it was not sent yet, or the history was cleared. Nothing was stored.`,
        ["listen"],
      );
    case "not-sent-yet":
      return refusal(
        `The person has words that are not sent yet for ${[about, ...others].map(keyOf).join(", ")}. Ask them to send or delete these. Nothing was deleted.`,
        ["listen"],
      );
    case "not-set":
      return refusal(about, ["settings"]);
    case "nothing-said":
      return refusal(
        `The person has said nothing about ${keyOf(about)} yet, so there is nothing to answer. Nothing was stored.`,
        ["listen"],
      );
    case "too-long":
    case "changed-elsewhere":
    case "file-unreadable":
    case "no-picture":
      return refusal(`${reason}: ${about}`);
  }
}
