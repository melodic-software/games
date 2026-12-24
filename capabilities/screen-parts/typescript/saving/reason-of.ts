import { word } from "../words/own.ts";
import { TookTooLong } from "./within-time.ts";

const noConnection =
  /^(Failed to fetch|NetworkError when attempting to fetch|Load failed|fetch failed|network error)/;

/**
 * Nobody answers. A server that is stuck gives nothing. One that is gone gives a TypeError, as a
 * fault in the code does, so only the words of Chrome, Firefox, Safari and Node tell them apart.
 */
export const hasStopped = (error: unknown): boolean =>
  error instanceof TookTooLong || (error instanceof TypeError && noConnection.test(error.message));

const nodeWriteError = /^(EACCES|EPERM|EROFS|ENOSPC)\b[^']*(?:'([^']+)')?/;

function messageOf(error: unknown): string {
  const message = typeof error === "object" && error && "message" in error ? error.message : error;
  return typeof message === "string" && message ? message : word("trouble.unknown");
}

/** What went wrong when something was saved or read, and what to do about it. Takes whatever was thrown. */
export function reasonOf(error: unknown): string {
  if (hasStopped(error)) {
    return word("trouble.noAnswer");
  }
  const message = messageOf(error);
  const [, code, place] = nodeWriteError.exec(message) ?? [];
  if (code === "ENOSPC") {
    return word("trouble.diskFull");
  }
  if (!code) {
    return message;
  }
  return place ? word("trouble.locked", { place }) : word("trouble.folderLocked");
}
