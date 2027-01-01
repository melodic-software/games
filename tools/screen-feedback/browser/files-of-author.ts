import { readCallouts } from "#node/slices/callouts/read-callouts.ts";
import { readRequest } from "#node/slices/request/read-request.ts";

import type { NewCallout } from "../core/callout.ts";
import type { Offered } from "../core/check-request.ts";
import { selectorsIn } from "../core/selectors.ts";
import type { FromAuthor } from "./from-author.ts";

export interface FilesOfAuthor {
  readonly request?: string;
  readonly callouts?: string;
}

async function textAt(path: string): Promise<string> {
  const answer = await fetch(new URL(path, document.baseURI), { mode: "same-origin" });
  if (!answer.ok) {
    throw new Error(`${path} was not read: ${answer.status}.`);
  }
  return answer.text();
}
const calloutsIn = (json: string): NewCallout[] =>
  readCallouts(json).map(({ selector, quote, frame, ...said }) => {
    if (frame !== undefined) {
      throw new Error(`A callout in the frame "${frame}" needs the window of an agent.`);
    }
    const place = {
      ...(selector !== undefined && { selector }),
      ...(quote !== undefined && { quote }),
    };
    return { ...said, selectors: selectorsIn(place) };
  });

export async function readFiles(
  { request, callouts }: FilesOfAuthor,
  offered: Offered,
): Promise<FromAuthor> {
  const [asked, explained] = await Promise.all(
    [request, callouts].map((path) => (path === undefined ? undefined : textAt(path))),
  );
  return {
    ...(asked !== undefined && { request: readRequest(asked, offered) }),
    ...(explained !== undefined && { callouts: calloutsIn(explained) }),
  };
}
