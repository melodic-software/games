import { type Answers, jsonFolder, Refusal } from "@melodic-software/local-web-server";

import type { SavedSet } from "../browser/presets/preset-store.ts";
import { word } from "../browser/strings.ts";

/** What savedSets asks the server of the page for. Each set is a file, in one folder for each subject. */
export function keepSets(folder: string): Answers {
  const all = jsonFolder(folder);
  async function setsOf(subject: string) {
    const sets = all.within(subject);
    const names = await sets.names();
    return Promise.all(names.map(async (name) => ({ name, values: await sets.read(name) })));
  }
  return {
    "GET /sets/": ({ rest }) => setsOf(rest),
    "POST /sets/": async ({ rest, sent }) => {
      const { name, values } = (sent ?? {}) as Partial<SavedSet>;
      if (typeof name !== "string" || values?.format !== "values") {
        throw new Refusal(word("sets.noSet"));
      }
      await all.within(rest).write(name, values);
      return setsOf(rest);
    },
  };
}
