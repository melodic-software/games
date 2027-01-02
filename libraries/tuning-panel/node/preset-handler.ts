import { type Answers, jsonFolder, Refusal } from "@melodic-software/local-web-server";

import type { Preset } from "../browser/presets/preset-store.ts";
import { word } from "../browser/strings.ts";

/** What savedPresets asks the server of the page for. Each preset is a file, in one folder for each subject. */
export function keepPresets(folder: string): Answers {
  const all = jsonFolder(folder);
  async function presetsOf(subject: string) {
    const presets = all.within(subject);
    const names = await presets.names();
    return Promise.all(names.map(async (name) => ({ name, values: await presets.read(name) })));
  }
  return {
    "GET /presets/": ({ rest }) => presetsOf(rest),
    "POST /presets/": async ({ rest, sent }) => {
      const { name, values } = (sent ?? {}) as Partial<Preset>;
      if (typeof name !== "string" || values?.format !== "values") {
        throw new Refusal(word("presets.unknown"));
      }
      await all.within(rest).write(name, values);
      return presetsOf(rest);
    },
  };
}
